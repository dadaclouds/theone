# The One: case management and EHR on Medplum

Web app for South Dakota I/DD waiver case management (intake, eligibility, support plans,
authorizations, incidents) plus outpatient charting, built on the Medplum FHIR server and
integrated with the FOCOS Connect EVV platform. React + TypeScript (Vite, Mantine,
`@medplum/react`). See `README.md` for features and `docs/decisions.md` for why things are built
the way they are. Read `docs/decisions.md` before changing data models or integrations.

## Medplum

Before planning or implementing Medplum features, read and follow `docs/medplum-rules.md`
(a copy of Medplum's agent rules, pinned to the Medplum version this app uses). For Medplum
documentation use https://www.medplum.com/docs/.

## Run it

```bash
docker compose up -d     # Medplum 5.2.17 + Postgres + Redis + mock FOCOS (first start ~2 min)
cp .env.defaults .env    # first time only
npm install
npm run seed             # demo clinic + clinicians; writes MEDPLUM_PROJECT_ID to .env
npm run seed:demo        # case-management and incident demo data
npm run dev              # http://localhost:3000, sign in as dr.chen@example.com / Riverside-demo-2026!
```

Restart `npm run dev` after any `.env` change. Mock FOCOS API and EVV simulator: http://localhost:4100.

## Before you push

```bash
npm run typecheck && npm test && npm run build
node scripts/e2e.mjs && node scripts/e2e-demo.mjs && node scripts/e2e-incidents.mjs
```

The browser suites need the Docker stack, both seeds and `npm run dev` running, plus Playwright
(`npm install --no-save playwright@1.63.0 && npx playwright install chromium`). CI runs all of
this on every pull request (`.github/workflows/ci.yml`).

## Where things are

- `src/lib/` FHIR builders and rules, pure and unit tested: `casemgmt/` (screening, plans,
  authorizations, FOCOS client and mapping), `incidents/`, `vitals.ts`, `notes.ts`, `billing.ts`
- `src/pages/` screens; `src/pages/patient/` chart tabs; `src/pages/incidents/`
- `focos-mock/` stand-in for the FOCOS Connect API and EVV app
- `scripts/` seeds and browser tests

## Rules for this project

- The repository holds code only. Never commit RFI responses, bid documents, Office files,
  `.env`, credentials or real participant data.
- FHIR R4 only, typed with `@medplum/fhirtypes`. Do not invent FHIR fields, search parameters
  or clinical codes; flag unverified codes for human review.
- Never update `User.email` directly (it drops the password); use the `$update-email` operation
  (`src/lib/accounts.ts`).
- Never put file or note content in `Attachment.data`; store it as a Binary
  (`createAttachment`; note text via `src/lib/noteStorage.ts`).
- Create records with conditional creates keyed on an identifier (`createResourceIfNoneExist`),
  never search-then-create; registration shows the pattern (`src/lib/registration.ts`).
- Add any new hardcoded clinical code to `src/lib/codeInventory.ts`; check codes with
  `npm run verify-codes`.
- Keep pure logic in `src/lib` with unit tests; screens stay thin.
- Allocate human-readable reference numbers with `uniqueNumber` (`src/lib/identifiers.ts`).
- Values marked as placeholders (incident types and deadlines, waiver names, HCPCS codes,
  screening instrument, Medicaid ID system, local code-system URLs) must be confirmed with
  DHS before production. Keep them in their constants files.
- Demo-only shortcuts (the FOCOS API key in the browser, `focos-mock/`) must not reach
  production; see `docs/decisions.md`.
