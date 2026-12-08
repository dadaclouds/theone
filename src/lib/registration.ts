// Patient registration with server-enforced uniqueness (Medplum rules: conditional creates keyed
// on identifiers, never search-then-create).
import type { MedplumClient } from '@medplum/core';
import type { Patient } from '@medplum/fhirtypes';
import { CM_SYSTEMS } from './casemgmt/constants';
import { SYSTEMS } from './constants';
import { generateMrn } from './fhir';

const idValue = (p: Patient, system: string) => p.identifier?.find((i) => i.system === system)?.value;

function samePerson(a: Patient, b: Patient): boolean {
  const n = (p: Patient) => `${p.name?.[0]?.family ?? ''}|${(p.name?.[0]?.given ?? []).join(' ')}`.toLowerCase();
  return n(a) === n(b) && a.birthDate === b.birthDate;
}

export class AlreadyRegisteredError extends Error {
  constructor(readonly existing: Patient) {
    super('A participant with this Medicaid ID is already registered');
  }
}

/**
 * Creates a patient with a unique MRN. `build(mrn)` returns the Patient to create. The MRN comes
 * from `initialMrn` (keep it stable across retries of the same submission, so a retry returns the
 * record already created) and is replaced only when it belongs to someone else.
 * Throws AlreadyRegisteredError when the Medicaid ID is already on file.
 */
export async function registerPatient(
  medplum: MedplumClient,
  build: (mrn: string) => Patient,
  initialMrn: string,
  newMrn: () => string = generateMrn,
  attempts = 5
): Promise<Patient> {
  let mrn = initialMrn;
  for (let i = 0; i < attempts; i++) {
    const patient = build(mrn);
    const medicaid = idValue(patient, CM_SYSTEMS.MEDICAID_ID);
    // OR search: no record may already hold this MRN or this Medicaid ID.
    const query = `identifier=${SYSTEMS.MRN}|${mrn}${medicaid ? `,${CM_SYSTEMS.MEDICAID_ID}|${medicaid}` : ''}`;
    let result: Patient;
    try {
      result = await medplum.createResourceIfNoneExist(patient, query);
    } catch (err) {
      // The MRN and the Medicaid ID match two different people: free the MRN and retry, so the
      // next attempt reports the Medicaid ID conflict on its own.
      if (/Multiple resources found/i.test(err instanceof Error ? err.message : String(err))) {
        mrn = newMrn();
        continue;
      }
      throw err;
    }
    if (idValue(result, SYSTEMS.MRN) === mrn && samePerson(result, patient)) {
      return result; // created now, or by an earlier attempt of this same submission
    }
    if (medicaid && idValue(result, CM_SYSTEMS.MEDICAID_ID) === medicaid) {
      throw new AlreadyRegisteredError(result);
    }
    mrn = newMrn(); // the MRN belongs to someone else
  }
  throw new Error('Could not allocate a unique MRN; try again');
}
