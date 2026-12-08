# Decisions

Why the system is built the way it is. Add a new entry (or amend one) when a decision changes;
keep entries short. Dates are when the decision was made.

## 1. Medplum is the clinical record; FOCOS Connect stays the service-delivery system (2026-11)

The case-management layer stores data as FHIR R4 on Medplum (open source, Apache 2.0).
FOCOS Connect (PHP, MySQL, AWS GovCloud, in production in South Dakota) keeps authorized
services, scheduling, EVV and the billing source. Neither replaces the other.

Integration contract (`src/lib/casemgmt/`):

- **Down to FOCOS:** an approved authorization (with the ISP goals it supports) is created or
  updated in FOCOS, keyed on `externalRef = ServiceRequest/{id}`.
- **Up from FOCOS:** EVV-verified visits, with goal data collected during the visit, become
  Encounters and goal-linked Observations, keyed on the FOCOS visit ID, so syncing is repeatable.
- Participants are matched on Medicaid ID.

`focos-mock/` implements this contract for demos and tests. To connect the real FOCOS API,
change `src/lib/casemgmt/focos.ts` to its endpoints and field names.

Non-clinical domains that FHIR fits poorly (staff scheduling by acuity, FMS payroll) belong in
FOCOS or a separate service, not as FHIR extensions.

## 2. Hosting (2026-11)

Target is AWS GovCloud (US), alongside FOCOS. CloudFront in the AWS commercial partition sits in
front (owner's decision); responses containing PHI must not be cached at the edge. Confirm with
DHS / state IT that this is acceptable. Medplum's stock AWS deployment uses CloudFront and does
not deploy to GovCloud as-is; use its Kubernetes (Helm) chart on EKS or adapt the deployment.

## 3. Identity and accounts (2026-11)

- Planned: one sign-in for FOCOS and case management through the existing AWS Cognito user
  pools (Medplum supports Cognito as an external OIDC provider). Not built yet; today users have
  Medplum accounts.
- Clinicians are invited as **project-scoped** accounts, so project admins can change their
  sign-in email. These accounts must sign in with the project ID, so `MEDPLUM_PROJECT_ID` is set
  in `.env` (`npm run seed` writes it).
- Sign-in email changes use Medplum's `$update-email` operation. Writing `User.email` directly as
  a project admin silently removes the password and locks the user out.

## 4. FHIR data model (2026-11 / 2026-12)

| Concept | Resources |
| --- | --- |
| Participant | `Patient` with Medicaid ID identifier (placeholder system) |
| Screening / level of care | `Questionnaire`, `QuestionnaireResponse`, `Observation` |
| Waiver enrollment, waitlist | `EpisodeOfCare` |
| Individual Support Plan, goals | `CarePlan`, `Goal` |
| Planned service / authorization | `ServiceRequest` (intent plan, then order); Division approval as `Task` |
| EVV visit, goal data | `Encounter` (based on the authorization), `Observation` with `focus` = Goal |
| Unit-cap alert | `Task` keyed on the FOCOS authorization |
| Incident | `AdverseEvent`; workflow, alerts, corrective actions as `Task`; investigation as `QuestionnaireResponse`; files as `DocumentReference` |
| Entity-only incident | `AdverseEvent.subject` is required and cannot be an Organization, so a `Group` (managing entity = the agency) stands in; the agency link itself is an extension |

Screening and investigation forms are Questionnaires so DHS can change them without code.

## 5. Placeholders to confirm with DHS (2026-11 / 2026-12)

Not real South Dakota values yet: the screening instrument and its tiers, waiver names, HCPCS
service codes and unit sizes, the Medicaid ID identifier system, incident types, critical
classification, deadlines and notification parties, and the local code-system URLs
(`https://focos-case-management.local/fhir/...`, `https://medplum-ehr.local/fhir/...`). Replace
the URLs with namespaces the organization controls before production data exists.

## 6. Demo-only shortcuts (2026-11)

- The FOCOS API key is exposed to the browser through `MEDPLUM_FOCOS_*` variables. In
  production the FOCOS integration runs server-side (Medplum Bot or an integration service)
  with the key in a secrets store.
- The case manager and the Division reviewer are the same user; production needs Medplum
  `AccessPolicy` roles (case manager, Division reviewer, incident investigator, provider).
- `docker-compose.yml` uses well-known passwords and turns off Medplum rate limits; it is for
  local development only.

## 7. Repository policy (2026-11)

The GitHub repository holds code only. RFI responses, the coverage matrix and other bid
material live in a shared drive, never in the repo.

## Known gaps

- Role-based access control (AccessPolicy) and field-level restrictions.
- Alerts are in-app tasks only; no email or SMS.
- Agency filtering of incidents runs in the browser (the agency link is an extension); add a
  custom search parameter before large volumes.
- No offline support in the case-management web app (the FOCOS EVV app has it).

## Known deviations from the Medplum rules (to fix)

- Clinical note text is stored base64 in `Attachment.data`; the rules ask for `Binary`
  resources via `createAttachment` (`src/lib/notes.ts`).
- Patient registration checks for an existing MRN, then creates (search-then-create); the rules
  prefer conditional creates keyed on the identifier (`src/pages/NewPatientPage.tsx`).
- The starter clinical code catalog (`src/lib/catalog.ts`) was written from memory and has not
  been verified against SNOMED CT, RxNorm, LOINC, ICD-10-CM or CVX.
