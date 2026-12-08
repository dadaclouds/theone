import type { Patient } from '@medplum/fhirtypes';
import { CM_SYSTEMS } from './casemgmt/constants';
import { SYSTEMS } from './constants';
import { AlreadyRegisteredError, registerPatient } from './registration';

const build = (medicaid?: string) => (mrn: string): Patient => ({
  resourceType: 'Patient',
  name: [{ given: ['Riley'], family: 'Morgan' }],
  birthDate: '2001-03-09',
  identifier: [{ system: SYSTEMS.MRN, value: mrn }, ...(medicaid ? [{ system: CM_SYSTEMS.MEDICAID_ID, value: medicaid }] : [])],
});

/** Fake server: If-None-Exist returns the first stored patient matching any identifier in the query. */
function fakeServer(existing: Patient[]) {
  const store = [...existing];
  const queries: string[] = [];
  return {
    queries,
    store,
    createResourceIfNoneExist: async (p: Patient, query: string) => {
      queries.push(query);
      const wanted = query.replace('identifier=', '').split(',');
      const match = store.find((s) => s.identifier?.some((i) => wanted.includes(`${i.system}|${i.value}`)));
      if (match) return match;
      const created = { ...p, id: `p${store.length + 1}` };
      store.push(created);
      return created;
    },
  };
}

describe('registerPatient', () => {
  test('creates with the given MRN and keys on MRN and Medicaid ID', async () => {
    const server = fakeServer([]);
    const p = await registerPatient(server as never, build('SD123'), '11111111');
    expect(p.id).toBe('p1');
    expect(server.queries[0]).toBe(`identifier=${SYSTEMS.MRN}|11111111,${CM_SYSTEMS.MEDICAID_ID}|SD123`);
  });

  test('a retry of the same submission returns the record instead of duplicating it', async () => {
    const server = fakeServer([]);
    const first = await registerPatient(server as never, build(), '11111111');
    const retry = await registerPatient(server as never, build(), '11111111');
    expect(retry.id).toBe(first.id);
    expect(server.store).toHaveLength(1);
  });

  test('picks a new MRN when the MRN belongs to someone else', async () => {
    const other: Patient = { resourceType: 'Patient', id: 'x', name: [{ family: 'Other' }], identifier: [{ system: SYSTEMS.MRN, value: '11111111' }] };
    const server = fakeServer([other]);
    const p = await registerPatient(server as never, build(), '11111111', () => '22222222');
    expect(p.identifier?.[0]?.value).toBe('22222222');
    expect(server.store).toHaveLength(2);
  });

  test('MRN and Medicaid ID matching two different people resolves to the Medicaid conflict', async () => {
    const a: Patient = { resourceType: 'Patient', id: 'a', name: [{ family: 'A' }], identifier: [{ system: CM_SYSTEMS.MEDICAID_ID, value: 'SD123' }] };
    const b: Patient = { resourceType: 'Patient', id: 'b', name: [{ family: 'B' }], identifier: [{ system: SYSTEMS.MRN, value: '11111111' }] };
    const server = fakeServer([a, b]);
    const create = server.createResourceIfNoneExist;
    server.createResourceIfNoneExist = async (p: Patient, q: string) => {
      const hits = [a, b].filter((x) => x.identifier?.some((i) => q.includes(`${i.system}|${i.value}`)));
      if (hits.length > 1) throw new Error('Multiple resources found matching condition');
      return create(p, q);
    };
    await expect(registerPatient(server as never, build('SD123'), '11111111', () => '33333333')).rejects.toBeInstanceOf(AlreadyRegisteredError);
  });

  test('refuses a Medicaid ID that is already registered', async () => {
    const other: Patient = { resourceType: 'Patient', id: 'x', name: [{ family: 'Somebody' }], identifier: [{ system: CM_SYSTEMS.MEDICAID_ID, value: 'SD123' }] };
    await expect(registerPatient(fakeServer([other]) as never, build('SD123'), '11111111')).rejects.toBeInstanceOf(AlreadyRegisteredError);
  });
});
