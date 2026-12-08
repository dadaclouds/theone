/**
 * Checks every hardcoded clinical code (src/lib/codeInventory.ts) against the code systems loaded
 * on a Medplum server, with CodeSystem/$validate-code.
 *
 *   npm run verify-codes                       # uses MEDPLUM_BASE_URL and the demo sign-in from .env
 *
 * A code only counts as INVALID when its code system is loaded completely (CodeSystem.content =
 * "complete"); a missing code in a partial system is reported as UNCONFIRMED. Load full
 * terminologies with CodeSystem/$import (licensed SNOMED CT, LOINC, RxNorm, ICD-10-CM, CVX, CPT)
 * to verify everything. Writes test-results/code-verification.md. Exits 1 if any code is invalid.
 */
import { MedplumClient } from '@medplum/core';
import type { CodeSystem, Parameters } from '@medplum/fhirtypes';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { listClinicalCodes, type InventoryCode } from '../src/lib/codeInventory';

const env: Record<string, string> = {};
const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
}
const get = (k: string, d = '') => process.env[k] ?? env[k] ?? d;

type Status = 'verified' | 'display differs' | 'INVALID' | 'unconfirmed (partial code system)' | 'unconfirmed (code system not loaded)';

async function main(): Promise<void> {
  const medplum = new MedplumClient({ baseUrl: get('MEDPLUM_BASE_URL', 'http://localhost:8103/') });
  const login = await medplum.startLogin({ email: get('DEMO_EMAIL', 'dr.chen@example.com'), password: get('DEMO_PASSWORD', 'Riverside-demo-2026!'), projectId: get('MEDPLUM_PROJECT_ID') || undefined });
  await medplum.processCode(login.code as string);

  const codes = listClinicalCodes();
  const systems = new Map<string, CodeSystem | undefined>();
  for (const url of new Set(codes.map((c) => c.system))) {
    systems.set(url, (await medplum.searchResources('CodeSystem', { url, _count: '1' }))[0]);
  }

  const rows: (InventoryCode & { status: Status; serverDisplay?: string })[] = [];
  for (const c of codes) {
    const cs = systems.get(c.system);
    if (!cs) {
      rows.push({ ...c, status: 'unconfirmed (code system not loaded)' });
      continue;
    }
    const res = (await medplum.get(`${medplum.fhirUrl('CodeSystem', '$validate-code')}?url=${encodeURIComponent(c.system)}&code=${encodeURIComponent(c.code)}`, { cache: 'no-cache' })) as Parameters;
    const ok = res.parameter?.find((p) => p.name === 'result')?.valueBoolean === true;
    const serverDisplay = res.parameter?.find((p) => p.name === 'display')?.valueString;
    if (ok) {
      const same = !serverDisplay || serverDisplay.trim().toLowerCase() === c.display.trim().toLowerCase();
      rows.push({ ...c, status: same ? 'verified' : 'display differs', serverDisplay });
    } else {
      rows.push({ ...c, status: cs.content === 'complete' ? 'INVALID' : 'unconfirmed (partial code system)' });
    }
  }

  const count = (s: Status) => rows.filter((r) => r.status === s).length;
  const statuses: Status[] = ['verified', 'display differs', 'INVALID', 'unconfirmed (partial code system)', 'unconfirmed (code system not loaded)'];
  const lines = [
    '# Clinical code verification',
    '',
    `Server: ${medplum.getBaseUrl()} · ${new Date().toISOString()} · ${rows.length} codes`,
    '',
    '| Status | Codes |',
    '| --- | --- |',
    ...statuses.map((s) => `| ${s} | ${count(s)} |`),
    '',
    '## Code systems',
    '',
    ...[...systems.entries()].map(([url, cs]) => `- ${url}: ${cs ? `loaded (${cs.content})` : 'not loaded'}`),
    '',
    '## Details',
    '',
    '| Status | System | Code | Display in app | Display on server | Used in |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows
      .sort((a, b) => statuses.indexOf(a.status) - statuses.indexOf(b.status) || a.system.localeCompare(b.system))
      .map((r) => `| ${r.status} | ${r.system} | ${r.code} | ${r.display} | ${r.serverDisplay ?? ''} | ${r.source} |`),
  ];
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/code-verification.md', lines.join('\n') + '\n');
  console.log(statuses.map((s) => `${s}: ${count(s)}`).join('\n'));
  console.log('Report: test-results/code-verification.md');
  if (count('INVALID') > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
