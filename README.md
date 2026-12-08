# Medplum EHR

A full outpatient electronic health record (EHR) web app built on the open-source
[Medplum](https://www.medplum.com) FHIR backend. Everything is stored as standard FHIR R4
resources, so the data is portable and interoperable from day one.

## Features

| Area | What clinicians can do |
| --- | --- |
| **Dashboard** | Today's schedule, visits in progress, my open tasks, unsigned notes, results-to-review count |
| **Patients** | Search by name / MRN / DOB, register patients (duplicate check, auto MRN), demographics, emergency contact, insurance |
| **Chart** | Allergy banner, summary, encounters, notes, problems, medications, allergies, vitals (trend charts + flowsheet), labs, immunizations, documents (file upload), appointments, secure messages, billing, full timeline |
| **Visits** | SOAP note with templates and 2-second autosave, vitals with BMI and abnormal flags, ICD-10 diagnoses, e-prescribing with **drug-allergy and duplicate-therapy alerts**, lab orders, immunizations, E/M + procedure coding, follow-up booking, **sign & lock** with electronic signature (Provenance), addenda |
| **Results** | Lab result entry (or interface feed) → automatic review task → results inbox with abnormal-first triage |
| **Scheduling** | Day schedule per provider, booking with conflict detection, check-in / no-show / cancel, start visit from appointment |
| **Tasks** | Care-team work queue (refills, follow-up calls, general), assignment, due dates, overdue flags |
| **Messaging** | Patient message threads |
| **Billing** | Claims (superbills) generated on visit signing, submit / void, CSV export |
| **Profiles & users** | Everyone edits their own name, credentials, phone, contact email and NPI (check-digit validated) and changes their password under **My profile**. Admins edit any clinician, change sign-in emails (user names), grant/revoke admin, and deactivate/reactivate accounts |
| **Admin** | Users, invite clinicians, audit events |

## FHIR data model

| Concept | Resource(s) |
| --- | --- |
| Patient, MRN | `Patient` (`identifier` system `https://medplum-ehr.local/fhir/mrn`) |
| Insurance | `Coverage` + payer `Organization` (self-pay `Coverage` created when needed) |
| Visit | `Encounter` (`in-progress` → `finished`, linked to `Appointment`) |
| Visit note | `DocumentReference` (LOINC 11506-3, Markdown SOAP, `docStatus` preliminary → final), addenda via `relatesTo: appends` |
| Signature | `Provenance` with `signature` |
| Problems / diagnoses | `Condition` (`problem-list-item` / `encounter-diagnosis`, ICD-10-CM + SNOMED) |
| Allergies | `AllergyIntolerance` (incl. SNOMED 716186003 "No known allergy") |
| Prescriptions | `MedicationRequest` (RxNorm) |
| Vitals | `Observation` (US Core vital-signs, LOINC, BP as 85354-9 panel) |
| Lab orders / results | `ServiceRequest` → `DiagnosticReport` + `Observation` (LOINC, reference ranges, interpretation) |
| Immunizations | `Immunization` (CVX) |
| Scheduling | `Appointment` |
| Work queue / inbox | `Task` (`review-result`, `refill-request`, `follow-up`, `general`) |
| Messages | `Communication` |
| Billing | `Claim` (CPT + ICD-10, fee schedule in `src/lib/catalog.ts`) |

Code pickers use a curated starter catalog (`src/lib/catalog.ts`) so the app works on any
Medplum project without loading terminologies; anything not in the catalog is saved as free
text and labelled "not coded".

## Getting started

Requirements: Node 22.18+ and Docker (Docker Desktop on a Mac).

```bash
docker compose up -d       # Medplum 5.2.17 + Postgres + Redis + mock FOCOS; first start ~2 min
cp .env.defaults .env      # first time only
npm install
npm run seed               # demo clinic and clinicians; writes MEDPLUM_PROJECT_ID to .env
npm run seed:demo          # case-management and incident demo data
npm run dev                # http://localhost:3000
```

Sign in as `dr.chen@example.com` / `Riverside-demo-2026!`. Check that Medplum is up at
http://localhost:8103/healthcheck. `docker compose down` stops everything; add `-v` to also
delete the database and start over. The Compose setup is for local development only (default
passwords, rate limits off).

The server URL can also be changed on the sign-in screen.

The portal name (header, sign-in page and browser tab) comes from `MEDPLUM_APP_NAME` in `.env`;
restart `npm run dev` or rebuild after changing it.

### User accounts and `MEDPLUM_PROJECT_ID`

Medplum has two kinds of accounts:

* **Clinic-owned (project-scoped)** – belong to your project. Project admins can change their
  sign-in email (user name). They must sign in with the project ID, so set `MEDPLUM_PROJECT_ID`
  in `.env` (`npm run seed` fills it in for you; it is also shown on the Admin page).
  With it set, **Invite clinician** creates clinic-owned accounts.
* **Server-wide** – can belong to several Medplum projects. Admins can still edit their name and
  profile, but only a Medplum server (super) administrator can change their sign-in email.

Sign-in emails are changed with Medplum's `$update-email` operation, which also signs the user
out everywhere (their password is unchanged). Never edit `User.email` directly: project admins
cannot see the password hash, so a direct update locks the user out.

### Backend options

* **Medplum hosted** – set `MEDPLUM_BASE_URL=https://api.medplum.com/`, create a project at
  app.medplum.com, and sign in.
* **Local Docker** – `docker compose up -d` as above (the default).
* **Self-hosted elsewhere** – run the Medplum server
  (see https://www.medplum.com/docs/self-hosting) with Postgres + Redis. Add this app's
  origin to the server's `allowedOrigins`.

### Demo data

`npm run seed` creates the project **Riverside Family Medicine** (override with `DEMO_PROJECT`), two clinic-owned
clinician accounts, writes `MEDPLUM_PROJECT_ID` to `.env`, and adds eight patients with
realistic histories, labs, appointments today, tasks and messages. On a fresh self-hosted
server it uses the default super-admin (`admin@example.com` / `medplum_admin`, override with
`MEDPLUM_ADMIN_EMAIL` / `MEDPLUM_ADMIN_PASSWORD`); otherwise it self-registers.

Sign in as `dr.chen@example.com` / `Riverside-demo-2026!` (or `dr.okafor@example.com`, same password).

## Case-management demo (FOCOS integration)

Demonstrates the case-management layer working with FOCOS Connect: intake and screening →
eligibility and waiver enrollment → Individual Support Plan with goals → service authorization
request → Division approval → authorization created in FOCOS → EVV visit with goal data →
visit, units and goal progress flow back.

`focos-mock/` is a stand-in for the FOCOS Connect API (authorizations in, EVV-verified visits out)
with a phone-style EVV simulator. Point `MEDPLUM_FOCOS_API_URL` at the real FOCOS API to replace it.

The Docker setup already runs it on http://localhost:4100. Without Docker, start it with
`npm run focos-mock`. `npm run seed:demo` adds Alex Rivera (history, goals, visits, cap alert,
incidents) and Taylor Morgan (a fresh referral for the live walkthrough). Re-running either seed
is safe; it refreshes today's appointments and changes nothing else.

Demo walkthrough (Taylor Morgan, Medicaid ID SD5582094):

1. **Eligibility** tab → New screening → Determine eligibility (CHOICES Waiver).
2. **Support plan** tab → Create ISP → Add goal → Add service → Request authorization.
3. **Approvals** (Division queue) → Approve and send to FOCOS.
4. Open the EVV simulator (http://localhost:4100 or **Services & visits → Open FOCOS EVV**), pick
   Taylor, Start visit, enter goal data, Stop visit & submit.
5. **Services & visits** → Sync from FOCOS: the verified visit, units used and (on **Support plan**)
   the goal's progress chart update. Alex Rivera shows a month of history and an 80% unit-cap alert.

Demo-only shortcuts, to replace before production:

* The FOCOS API key is exposed to the browser (`MEDPLUM_FOCOS_*` env vars); production runs the
  FOCOS integration server-side (Medplum Bot or integration service) with the key in a secrets store.
* The screening instrument and its tier thresholds are illustrative, not a South Dakota tool.
* Waiver names, HCPCS service codes and the Medicaid ID identifier system are placeholders to
  confirm with DHS (`src/lib/casemgmt/constants.ts`).
* Sign-in uses Medplum accounts; the planned shared AWS Cognito sign-in with FOCOS is not wired up.

`node scripts/e2e-demo.mjs` runs the whole story in a browser (10 steps).

## Incident reporting

**Incidents** (navigation) and each participant's **Incidents** tab cover critical and general
incident reporting, investigation and review:

* **Link to a participant or an entity.** An incident concerns a participant (optionally at a
  provider agency and site) or a provider agency alone, with an optional site, for incidents
  with no individual participant. Agencies and sites can be added while reporting.
* **Report:** type, critical flag (defaults by type), severity, occurred / near miss, when it
  happened and was discovered, narrative, immediate actions, injury, staff and witnesses, and who
  has been notified.
* **Workflow and deadlines:** Reported → Investigation → Closure review → Closed. Critical
  incidents must have an investigator within 24 hours and finish investigation in 30 days
  (non-critical: 72 hours / 45 days). Overdue cases are flagged; the navigation badge counts open
  critical incidents.
* **Alerts:** a critical incident creates an alert task for the participant's case manager.
* **Investigation and root cause analysis:** a configurable form (FHIR Questionnaire) with
  findings, contributing factors, root cause and prevention; required before closing a critical
  incident.
* **Corrective actions** with owners and due dates, **attachments**, and a **case history**.

FHIR model: the incident is an `AdverseEvent`. Its required subject is the participant, or a
`Group` standing in for the provider agency (FHIR does not allow an organization as subject); the
agency link, narrative and notifications are extensions. Workflow, alerts and corrective actions
are `Task`s; the investigation is a `QuestionnaireResponse`; attachments are `DocumentReference`s.

To confirm with DHS before production (`src/lib/incidents/constants.ts`): incident types,
critical classification, deadlines and notification parties are placeholders. Agency filtering
runs in the browser because the agency link is an extension; add a custom search parameter before
large volumes. Alerts are in-app tasks (no email or SMS yet), and there are no role restrictions
on who may investigate or close.

`node scripts/e2e-incidents.mjs` runs the full incident lifecycle in a browser (10 steps).

## Tests

```bash
npm test                   # unit tests for clinical logic (allergy screening, vitals, notes, labs, billing)
npm run typecheck
npm run e2e                # 27-step browser walkthrough; needs the app + seeded server running and Playwright installed
node scripts/e2e-demo.mjs  # 10-step case-management demo story (needs seed:demo)
node scripts/e2e-incidents.mjs  # 10-step incident lifecycle (needs seed:demo)
```

## Working on this project

* `CLAUDE.md` is the short guide for developers and for Claude Code (loaded automatically):
  how to run, test and the project rules.
* `docs/decisions.md` records why things are built the way they are, the placeholders to
  confirm with DHS, and known gaps. Update it when a decision changes.
* `docs/medplum-rules.md` is Medplum's guidance for building on Medplum, pinned to the version
  in use.
* Work on a branch and open a pull request; CI runs the type check, unit tests, build and all
  browser suites against the Docker stack.
* The repository holds code only: no RFI or bid documents, `.env` files or real participant data.

## Before using with real patients

This is a complete, working foundation, not a certified EHR. Before production:

* **Access control** – add Medplum `AccessPolicy` resources per role (physician, nurse, front desk, billing).
* **Compliance** – HIPAA hosting with a BAA, MFA, session timeouts, backup/DR, audit review.
* **Terminology** – load full SNOMED CT / RxNorm / LOINC / ICD-10 into Medplum, or swap `CodeInput` for Medplum's ValueSet-backed `CodingInput`.
* **Clinical decision support** – the allergy screen is name/class matching; integrate a commercial drug-interaction database for production.
* **Integrations** – e-prescribing (Medplum offers DoseSpot/ScriptSure), lab interfaces (e.g. Health Gorilla), clearinghouse for claims (837P), patient portal.
* **Certification** – ONC Health IT certification if you need it for incentive programs.

## Project layout

```
src/
  lib/           FHIR builders & clinical logic (pure, unit tested)
  components/    shell, pickers, clinical forms (prescribe, allergy, labs, vitals, …)
  pages/         dashboard, patients, schedule, inbox, tasks, messages, billing, admin
  pages/patient/ chart and its tabs
  pages/encounter/ visit documentation
scripts/
  seed.ts        demo data
  e2e.mjs        browser walkthrough
```
