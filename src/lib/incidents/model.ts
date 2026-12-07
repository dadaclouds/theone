// Pure builders and readers for incident records (FHIR AdverseEvent + workflow Task).
import type { AdverseEvent, Group, Location, Organization, Patient, Practitioner, Reference, Task } from '@medplum/fhirtypes';
import { DEADLINES, INC_EXT, INC_SYSTEMS, INC_TASK, INCIDENT_TYPES, NOTIFICATION_PARTIES, type Stage } from './constants';

export interface IncidentInput {
  number: string;
  participant?: Reference<Patient>;
  /** Group standing in for the provider agency when no participant is involved (AdverseEvent.subject is required). */
  entityGroup?: Reference<Group>;
  agency?: Reference<Organization>;
  site?: Reference<Location>;
  typeCode: string;
  critical: boolean;
  severity: 'mild' | 'moderate' | 'severe';
  actuality: 'actual' | 'potential';
  occurred: string;
  discovered?: string;
  narrative: string;
  immediateActions?: string;
  injury: boolean;
  notifications: { party: string; at: string }[];
  staffInvolved: string[];
  recorder?: Reference<Practitioner>;
  reportedAt: string;
}

export function incidentNumber(year: number, sequence: number): string {
  return `INC-${year}-${String(sequence).padStart(5, '0')}`;
}

export function buildIncident(input: IncidentInput): AdverseEvent {
  const subject = input.participant ?? input.entityGroup;
  if (!subject) throw new Error('An incident must be linked to a participant or a provider agency');
  if (!input.participant && !input.agency) throw new Error('An entity incident needs a provider agency');
  if (!input.narrative.trim()) throw new Error('Describe what happened');
  const type = INCIDENT_TYPES.find((t) => t.code === input.typeCode);
  if (!type) throw new Error(`Unknown incident type ${input.typeCode}`);
  const extension: AdverseEvent['extension'] = [
    { url: INC_EXT.NARRATIVE, valueMarkdown: input.narrative.trim() },
    { url: INC_EXT.INJURY, valueBoolean: input.injury },
  ];
  if (input.agency) extension.push({ url: INC_EXT.PROVIDER_AGENCY, valueReference: input.agency });
  if (input.immediateActions?.trim()) extension.push({ url: INC_EXT.IMMEDIATE_ACTIONS, valueString: input.immediateActions.trim() });
  for (const n of input.notifications) {
    const party = NOTIFICATION_PARTIES.find((p) => p.code === n.party);
    extension.push({
      url: INC_EXT.NOTIFICATION,
      extension: [
        { url: 'party', valueCoding: { system: INC_SYSTEMS.NOTIFICATION_PARTY, code: n.party, display: party?.display } },
        { url: 'notifiedAt', valueDateTime: n.at },
      ],
    });
  }
  return {
    resourceType: 'AdverseEvent',
    identifier: { system: INC_SYSTEMS.INCIDENT_NUMBER, value: input.number },
    actuality: input.actuality,
    event: { coding: [{ system: INC_SYSTEMS.INCIDENT_TYPE, code: type.code, display: type.display }], text: type.display },
    subject: subject as AdverseEvent['subject'],
    date: input.occurred,
    detected: input.discovered,
    recordedDate: input.reportedAt,
    location: input.site,
    seriousness: { coding: [{ system: INC_SYSTEMS.SERIOUSNESS, code: input.critical ? 'Serious' : 'Non-serious', display: input.critical ? 'Serious' : 'Non-serious' }], text: input.critical ? 'Critical' : 'Non-critical' },
    severity: { coding: [{ system: INC_SYSTEMS.SEVERITY, code: input.severity, display: input.severity[0].toUpperCase() + input.severity.slice(1) }] },
    recorder: input.recorder,
    contributor: input.staffInvolved.filter((s) => s.trim()).map((s) => ({ display: s.trim() })),
    extension,
  };
}

/** Group that represents a provider agency as an incident subject. */
export function entityGroup(org: Organization): Group {
  return {
    resourceType: 'Group',
    identifier: [{ system: INC_SYSTEMS.ENTITY_GROUP, value: `Organization/${org.id}` }],
    type: 'person',
    actual: false,
    name: `${org.name} (provider agency)`,
    managingEntity: { reference: `Organization/${org.id}`, display: org.name },
  };
}

export function deadlines(reportedAt: string, critical: boolean): { reviewDue: string; investigationDue: string } {
  const d = critical ? DEADLINES.critical : DEADLINES.standard;
  const t = new Date(reportedAt).getTime();
  return { reviewDue: new Date(t + d.reviewHours * 3600_000).toISOString(), investigationDue: new Date(t + d.investigationHours * 3600_000).toISOString() };
}

// ---- readers ----
export const isCritical = (ae: AdverseEvent): boolean => ae.seriousness?.coding?.[0]?.code === 'Serious';
export const incidentType = (ae: AdverseEvent): string => ae.event?.text ?? ae.event?.coding?.[0]?.display ?? 'Incident';
export const incidentNumberOf = (ae: AdverseEvent): string | undefined => ae.identifier?.value;
export const extValue = (ae: AdverseEvent, url: string) => ae.extension?.find((e) => e.url === url);
export const narrative = (ae: AdverseEvent): string => extValue(ae, INC_EXT.NARRATIVE)?.valueMarkdown ?? '';
export const agencyOf = (ae: AdverseEvent): Reference<Organization> | undefined => extValue(ae, INC_EXT.PROVIDER_AGENCY)?.valueReference as Reference<Organization> | undefined;
export const participantOf = (ae: AdverseEvent): Reference<Patient> | undefined =>
  ae.subject.reference?.startsWith('Patient/') ? (ae.subject as Reference<Patient>) : undefined;
export function notificationsOf(ae: AdverseEvent): { party: string; display: string; at?: string }[] {
  return (ae.extension ?? [])
    .filter((e) => e.url === INC_EXT.NOTIFICATION)
    .map((e) => {
      const c = e.extension?.find((x) => x.url === 'party')?.valueCoding;
      return { party: c?.code ?? '', display: c?.display ?? c?.code ?? '', at: e.extension?.find((x) => x.url === 'notifiedAt')?.valueDateTime };
    });
}

/** "Alex Rivera" / "Prairie Community Supports" / "Alex Rivera · Prairie Community Supports". */
export function linkedLabel(ae: AdverseEvent): string {
  return [participantOf(ae)?.display, agencyOf(ae)?.display].filter(Boolean).join(' · ') || ae.subject.display || 'Unlinked';
}

export const stageOf = (task: Task | undefined): Stage => (task?.businessStatus?.text as Stage | undefined) ?? 'Reported';
export const isOpen = (task: Task | undefined): boolean => !!task && !['completed', 'cancelled'].includes(task.status);
export function isOverdue(task: Task | undefined, now = new Date()): boolean {
  const due = task?.restriction?.period?.end;
  return isOpen(task) && !!due && new Date(due) < now;
}
export const isCaseTask = (t: Task): boolean => t.code?.coding?.some((c) => c.system === INC_SYSTEMS.TASK && c.code === INC_TASK.CASE) ?? false;
