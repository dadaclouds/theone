// End-to-end check of the incident reporting module.
// Needs: app (npm run dev), Medplum, seed + seed:demo.   DEMO_EMAIL=... node scripts/e2e-incidents.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');

const APP = process.env.APP_URL ?? 'http://localhost:3000';
const EMAIL = process.env.DEMO_EMAIL ?? 'dr.chen@example.com';
const PASSWORD = process.env.DEMO_PASSWORD ?? 'Riverside-demo-2026!';
const OUT = process.env.SHOT_DIR ?? 'test-results/incidents';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 200)}`));
page.on('response', (r) => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`));

const results = [];
let step = 0;
let stop = false;
async function check(name, fn) {
  if (stop) { results.push(`SKIP ${name}`); return; }
  step++;
  const before = errors.length;
  try { await fn(); results.push(`PASS ${name}`); } catch (err) { results.push(`FAIL ${name}: ${err.message.split('\n')[0]}`); stop = true; }
  await page.screenshot({ path: `${OUT}/${String(step).padStart(2, '0')}-${name.replace(/\W+/g, '-').toLowerCase()}.png`, fullPage: true });
  if (errors.length > before) results.push(...errors.slice(before).map((e) => `   ! ${e}`));
}
const see = (l, timeout = 10000) => l.first().waitFor({ state: 'visible', timeout });
const modal = () => page.locator('.mantine-Modal-content');
const pick = async (label, option) => { await modal().getByRole('textbox', { name: label }).click(); await page.getByRole('option', { name: option, exact: true }).click(); };
const tag = String(Date.now()).slice(-5);
const agencyName = `Test Agency ${tag}`;
let participantIncident = '';
let entityIncident = '';

const badgeCount = async () => {
  const b = page.locator('.mantine-NavLink-root', { hasText: 'Incidents' }).locator('.mantine-Badge-root');
  return (await b.count()) ? Number(await b.innerText()) : 0;
};

await check('sign in', async () => {
  await page.goto(`${APP}/signin`);
  await page.locator('input[name="email"]').fill(EMAIL);
  await page.getByRole('button', { name: /next|continue|sign in/i }).first().click();
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();
  await see(page.getByText("Today's schedule"), 20000);
});

await check('seeded incidents appear in the queue', async () => {
  await page.goto(`${APP}/incidents`);
  await see(page.getByTestId('incident-row').filter({ hasText: 'Serious injury' }));
  await see(page.getByTestId('incident-row').filter({ hasText: /Overdue/ }));
});

let badgeBefore = 0;
await check('report a critical incident from the participant chart', async () => {
  badgeBefore = await badgeCount();
  await page.getByLabel('Search participants').fill('SD4471023');
  await page.getByRole('option', { name: /Alex Rivera/ }).click();
  await page.getByRole('tab', { name: 'Incidents' }).click();
  await page.getByRole('button', { name: 'Report incident' }).click();
  await see(modal().getByText('Participant: Alex Rivera'));
  await pick('Incident type', 'Alleged neglect');
  if (!(await modal().getByLabel(/Critical incident/).isChecked())) throw new Error('neglect should default to critical');
  await modal().getByLabel('What happened').fill(`Test ${tag}: lunch was not provided at the day program.`);
  await modal().getByLabel('Guardian or legal representative').check();
  await modal().getByRole('button', { name: 'Submit incident report' }).click();
  await see(page.getByTestId('incident-number'));
  participantIncident = (await page.getByTestId('incident-number').innerText()).trim();
  await see(page.getByText('Critical', { exact: true }));
  await see(page.getByTestId('incident-stage').getByText('Reported'));
  await see(page.getByText('Alert sent to'));
  for (let i = 0; i < 20 && (await badgeCount()) <= badgeBefore; i++) await page.waitForTimeout(250);
  if ((await badgeCount()) !== badgeBefore + 1) throw new Error(`Incidents badge ${await badgeCount()}, expected ${badgeBefore + 1}`);
});

await check('critical incident alert reaches the case manager task list', async () => {
  await page.goto(`${APP}/tasks`);
  await see(page.getByText(new RegExp(`Critical incident ${participantIncident} reported for Alex Rivera`)));
});

await check('report an entity incident with a new agency and site', async () => {
  await page.goto(`${APP}/incidents`);
  await page.getByRole('button', { name: 'Report incident' }).click();
  await modal().getByText('About a provider agency or site').click();
  await modal().getByLabel('New agency name').fill(agencyName);
  await modal().getByRole('button', { name: 'Add' }).first().click();
  await see(modal().getByRole('textbox', { name: 'Provider agency' }).and(page.locator(`[value="${agencyName}"]`)));
  await modal().getByLabel('New site name').fill('North Group Home');
  await modal().getByRole('button', { name: 'Add' }).nth(1).click();
  await see(modal().locator('[value="North Group Home"]'));
  await pick('Incident type', 'Unsafe environment or facility issue');
  await modal().getByLabel('What happened').fill('Back door lock broken overnight.');
  await modal().getByRole('button', { name: 'Submit incident report' }).click();
  await see(page.getByTestId('incident-number'));
  entityIncident = (await page.getByTestId('incident-number').innerText()).trim();
  await see(page.getByTestId('incident-links').getByText('None (entity incident)'));
  await see(page.getByTestId('incident-links').getByText(agencyName));
  await see(page.getByTestId('incident-links').getByText('North Group Home'));
});

await check('queue filters by agency', async () => {
  await page.goto(`${APP}/incidents`);
  await page.getByRole('textbox', { name: 'Filter by agency' }).click();
  await page.getByRole('option', { name: agencyName }).click();
  await see(page.getByTestId('incident-row').filter({ hasText: entityIncident }));
  if ((await page.getByTestId('incident-row').count()) !== 1) throw new Error('agency filter should leave one incident');
});

await check('assign investigator and complete the investigation', async () => {
  await page.goto(`${APP}/incidents`);
  await page.getByLabel('Search incidents').fill(participantIncident);
  await page.getByTestId('incident-row').first().click();
  await page.getByTestId('stage-actions').getByRole('textbox', { name: 'Investigator' }).click();
  await page.getByRole('option', { name: /Okafor/ }).click();
  await page.getByRole('button', { name: 'Assign and start investigation' }).click();
  await see(page.getByTestId('incident-stage').getByText('Investigation'));
  if (!(await page.getByRole('button', { name: 'Submit for closure review' }).isDisabled())) throw new Error('critical incident should need an investigation first');
  await page.getByRole('button', { name: 'Complete investigation' }).click();
  const m = modal();
  await m.getByLabel(/What happened \(investigation findings\)/).fill('Lunch delivery was missed due to a scheduling error.');
  await m.getByLabel('Substantiated', { exact: true }).check({ force: true });
  await m.getByLabel('Staffing levels', { exact: true }).check({ force: true });
  await m.getByLabel(/^Root cause/).fill('No backup plan when the lunch driver is absent.');
  await m.getByRole('button', { name: 'Save investigation' }).click();
  await see(page.getByTestId('investigation-summary').getByText('Substantiated'));
  await see(page.getByTestId('investigation-summary').getByText(/No backup plan/));
});

await check('corrective action and attachment', async () => {
  await page.getByTestId('corrective-actions').getByRole('button', { name: 'Add' }).click();
  await modal().getByLabel('Action').fill('Create a backup lunch delivery plan');
  await modal().getByLabel('Responsible person or agency').fill('Prairie Community Supports');
  await modal().getByRole('button', { name: 'Add action' }).click();
  await see(page.getByTestId('corrective-actions').getByText('Create a backup lunch delivery plan'));
  await page.locator('.mantine-Modal-overlay').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
  await page.getByTestId('corrective-actions').getByRole('checkbox').first().click();
  await see(page.getByTestId('corrective-actions').getByText('Completed'));
  const file = `${OUT}/statement.txt`;
  writeFileSync(file, 'Witness statement (test).');
  await page.locator('input[type="file"]').setInputFiles(file);
  await see(page.getByText('Document attached'));
  await see(page.getByRole('link', { name: 'statement.txt' }));
});

await check('submit for closure and close', async () => {
  await page.getByRole('button', { name: 'Submit for closure review' }).click();
  await see(page.getByTestId('incident-stage').getByText('Closure review'));
  await page.getByLabel('Closing summary').fill('Backup plan in place; guardian informed of findings.');
  await page.getByRole('button', { name: 'Close incident' }).click();
  await see(page.getByTestId('incident-stage').getByText('Closed'));
  await see(page.getByText(/Closed\. Outcome: Resolved\./).first());
  for (let i = 0; i < 20 && (await badgeCount()) !== badgeBefore; i++) await page.waitForTimeout(250);
  if ((await badgeCount()) !== badgeBefore) throw new Error('Incidents badge did not drop after closing');
});

await check('participant incidents tab lists the incident', async () => {
  await page.getByRole('link', { name: 'Alex Rivera' }).or(page.getByText('Alex Rivera', { exact: true })).first().click();
  await see(page.getByTestId('incident-row').filter({ hasText: participantIncident }));
});

await browser.close();
console.log(results.join('\n'));
const failed = results.filter((r) => r.startsWith('FAIL')).length;
console.log(`\n${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
