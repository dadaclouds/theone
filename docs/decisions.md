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

## 8. Note text lives in Binary resources (2026-12)

Medplum rule: never base64 in `Attachment.data`. Note text is stored with `createAttachment`
(`src/lib/noteStorage.ts`). A draft reuses one Binary, overwritten on each autosave, so drafting
leaves no orphaned files. Binary updates replace content without keeping versions, so a signed note
stores a SHA-1 hash of its text in `Attachment.hash`, and the note view warns if the text no
longer matches. Notes saved before this change (inline `data`) still display; they move to a
Binary the next time a draft is saved.

## 9. Registration uses conditional creates (2026-12)

Medplum rule: conditional creates keyed on identifiers, never search-then-create. New participants
are created with `If-None-Exist` on their MRN or Medicaid ID (`src/lib/registration.ts`). The MRN
is fixed for the life of the form, so a retried submission returns the record already created;
an MRN that belongs to someone else is replaced; a Medicaid ID already on file is a hard stop.
The payer Organization and the Coverage are conditional creates too. The "possible duplicate"
check on surname and birth date remains, as an advisory prompt for a human decision.

## 10. Clinical codes are flagged as unverified until checked (2026-12)

Medplum rule: do not invent codes; flag unverified ones for human review. Every hardcoded code is
listed in `src/lib/codeInventory.ts` (a unit test fails if one code is used with two different
labels). The picker labels catalog codes "starter code, not yet verified" until
`CODE_CATALOG_VERIFIED` is set in `src/lib/catalog.ts`. HCPCS now uses the system URL Medplum
documents; records saved with the earlier OID are still read.

`npm run verify-codes` checks every code with `CodeSystem/$validate-code` and writes
`test-results/code-verification.md`. On the development server (2026-12-08): 0 invalid, 6
confirmed, 220 unconfirmed because the local server holds only sample subsets of each code system.
**Still to do:** import licensed SNOMED CT, LOINC, RxNorm, ICD-10-CM, CVX, CPT and HCPCS into a
Medplum server (`CodeSystem/$import`), or use one that has them, run `npm run verify-codes`, fix
anything reported, then set `CODE_CATALOG_VERIFIED`.

## Known deviations from the Medplum rules

None known. Related limitation: incident and authorization reference numbers are allocated by
checking that a random number is unused, then writing it (`src/lib/identifiers.ts`). Collisions
are very unlikely but not impossible under concurrent use; production should allocate them
server-side (for example a Medplum Bot with a counter).
