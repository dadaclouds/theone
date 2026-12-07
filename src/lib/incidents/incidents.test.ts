import type { Task } from '@medplum/fhirtypes';
import { INC_EXT, INC_SYSTEMS } from './constants';
import { agencyOf, buildIncident, deadlines, entityGroup, incidentNumber, isCritical, isOverdue, linkedLabel, narrative, notificationsOf, participantOf, stageOf, type IncidentInput } from './model';

const base: IncidentInput = {
  number: 'INC-2026-00007',
  typeCode: 'serious-injury',
  critical: true,
  severity: 'moderate',
  actuality: 'actual',
  occurred: '2026-12-01T15:30:00Z',
  narrative: 'Fell on the stairs at the day program.',
  injury: true,
  notifications: [{ party: 'guardian', at: '2026-12-01T16:00:00Z' }],
  staffInvolved: ['Jordan Lee', ' '],
  reportedAt: '2026-12-01T16:10:00Z',
};

describe('incident records', () => {
  test('participant incident', () => {
    const ae = buildIncident({ ...base, participant: { reference: 'Patient/p1', display: 'Alex Rivera' }, agency: { reference: 'Organization/o1', display: 'Prairie Community Supports' }, site: { reference: 'Location/l1' } });
    expect(ae.subject).toEqual({ reference: 'Patient/p1', display: 'Alex Rivera' });
    expect(ae.identifier).toEqual({ system: INC_SYSTEMS.INCIDENT_NUMBER, value: 'INC-2026-00007' });
    expect(ae.location).toEqual({ reference: 'Location/l1' });
    expect(isCritical(ae)).toBe(true);
    expect(participantOf(ae)?.display).toBe('Alex Rivera');
    expect(agencyOf(ae)?.reference).toBe('Organization/o1');
    expect(narrative(ae)).toBe('Fell on the stairs at the day program.');
    expect(notificationsOf(ae)).toEqual([{ party: 'guardian', display: 'Guardian or legal representative', at: '2026-12-01T16:00:00Z' }]);
    expect(ae.contributor).toEqual([{ display: 'Jordan Lee' }]);
    expect(linkedLabel(ae)).toBe('Alex Rivera · Prairie Community Supports');
  });

  test('entity incident uses the agency group as subject', () => {
    const group = entityGroup({ resourceType: 'Organization', id: 'o1', name: 'Prairie Community Supports' });
    expect(group).toMatchObject({ type: 'person', actual: false, managingEntity: { reference: 'Organization/o1' } });
    const ae = buildIncident({ ...base, critical: false, typeCode: 'environment', agency: { reference: 'Organization/o1', display: 'Prairie Community Supports' }, entityGroup: { reference: 'Group/g1', display: group.name } });
    expect(ae.subject.reference).toBe('Group/g1');
    expect(participantOf(ae)).toBeUndefined();
    expect(isCritical(ae)).toBe(false);
    expect(ae.seriousness?.coding?.[0]?.code).toBe('Non-serious');
    expect(linkedLabel(ae)).toBe('Prairie Community Supports');
  });

  test('validation', () => {
    expect(() => buildIncident(base)).toThrow('participant or a provider agency');
    expect(() => buildIncident({ ...base, entityGroup: { reference: 'Group/g1' } })).toThrow('needs a provider agency');
    expect(() => buildIncident({ ...base, participant: { reference: 'Patient/p1' }, narrative: ' ' })).toThrow('Describe what happened');
    expect(() => buildIncident({ ...base, participant: { reference: 'Patient/p1' }, typeCode: 'nope' })).toThrow('Unknown incident type');
    expect(buildIncident({ ...base, participant: { reference: 'Patient/p1' } }).extension?.some((e) => e.url === INC_EXT.PROVIDER_AGENCY)).toBe(false);
  });

  test('deadlines and overdue', () => {
    expect(deadlines('2026-12-01T16:00:00Z', true)).toEqual({ reviewDue: '2026-12-02T16:00:00.000Z', investigationDue: '2026-12-31T16:00:00.000Z' });
    expect(deadlines('2026-12-01T16:00:00Z', false).reviewDue).toBe('2026-12-04T16:00:00.000Z');
    const task = { resourceType: 'Task', status: 'requested', intent: 'order', restriction: { period: { end: '2026-12-02T16:00:00Z' } } } as Task;
    expect(isOverdue(task, new Date('2026-12-02T15:00:00Z'))).toBe(false);
    expect(isOverdue(task, new Date('2026-12-02T17:00:00Z'))).toBe(true);
    expect(isOverdue({ ...task, status: 'completed' }, new Date('2027-01-01'))).toBe(false);
    expect(stageOf(undefined)).toBe('Reported');
    expect(incidentNumber(2026, 7)).toBe('INC-2026-00007');
  });
});

describe('unique reference numbers', () => {
  test('retries until a number is free', async () => {
    const { uniqueNumber } = await import('../identifiers');
    const taken = new Set(['INC-2026-00001', 'INC-2026-00002']);
    const values = [0.00001, 0.00002, 0.00003];
    let i = 0;
    const fake = { searchOne: async (_t: string, q: { identifier: string }) => (taken.has(q.identifier.split('|')[1]) ? {} : undefined) };
    const n = await uniqueNumber(fake as never, 'Task', 'sys', (x) => incidentNumber(2026, x), () => values[i++]);
    expect(n).toBe('INC-2026-00003');
    await expect(uniqueNumber({ searchOne: async () => ({}) } as never, 'Task', 'sys', (x) => String(x), () => 0.5, 3)).rejects.toThrow('unique reference number');
  });
});
