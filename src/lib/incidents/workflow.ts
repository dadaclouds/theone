// Incident workflows shared by the web app and the demo seed script.
import type { MedplumClient } from '@medplum/core';
import type { AdverseEvent, Attachment, DocumentReference, Group, Organization, Practitioner, QuestionnaireResponse, Reference, Task } from '@medplum/fhirtypes';
import { uniqueNumber } from '../identifiers';
import { INC_SYSTEMS, INC_TASK, type Stage } from './constants';
import { buildIncident, deadlines, entityGroup, incidentNumber, incidentNumberOf, incidentType, isCritical, linkedLabel, participantOf, type IncidentInput } from './model';

const taskCode = (code: string, display: string) => ({ coding: [{ system: INC_SYSTEMS.TASK, code, display }], text: display });
const note = (text: string, author?: Reference<Practitioner>, time = new Date().toISOString()) => ({ text, time, authorReference: author });

/** Finds or creates the Group that stands in for a provider agency as an incident subject. */
export async function ensureEntityGroup(medplum: MedplumClient, agency: Reference<Organization>): Promise<Reference<Group>> {
  const org = await medplum.readReference(agency);
  const group = await medplum.createResourceIfNoneExist(entityGroup(org), `identifier=${INC_SYSTEMS.ENTITY_GROUP}|Organization/${org.id}`);
  return { reference: `Group/${group.id}`, display: group.name };
}

export interface ReportResult {
  incident: AdverseEvent;
  caseTask: Task;
  alerts: Task[];
}

/**
 * Files a new incident: the AdverseEvent, a case Task that drives the workflow and deadlines,
 * and, for critical incidents, an alert Task to the participant's case manager.
 */
export async function reportIncident(
  medplum: MedplumClient,
  input: Omit<IncidentInput, 'number' | 'entityGroup' | 'reportedAt'> & { reportedAt?: string }
): Promise<ReportResult> {
  const reportedAt = input.reportedAt ?? new Date().toISOString();
  const now = new Date(reportedAt);
  // Uniqueness is checked on the case Task, whose identifier is searchable (AdverseEvent's is not).
  const number = await uniqueNumber(medplum, 'Task', INC_SYSTEMS.INCIDENT_NUMBER, (n) => incidentNumber(now.getFullYear(), n));
  const group = input.participant ? undefined : input.agency ? await ensureEntityGroup(medplum, input.agency) : undefined;
  const incident = await medplum.createResource(buildIncident({ ...input, number, entityGroup: group, reportedAt }));
  const critical = isCritical(incident);
  const { reviewDue } = deadlines(reportedAt, critical);
  const caseTask = await medplum.createResource<Task>({
    resourceType: 'Task',
    identifier: [{ system: INC_SYSTEMS.INCIDENT_NUMBER, value: number }],
    status: 'requested',
    intent: 'order',
    priority: critical ? 'urgent' : 'routine',
    code: taskCode(INC_TASK.CASE, 'Incident case'),
    businessStatus: { text: 'Reported' satisfies Stage },
    description: `${number} · ${incidentType(incident)} · ${linkedLabel(incident)}`,
    focus: { reference: `AdverseEvent/${incident.id}`, display: number },
    for: incident.subject,
    requester: input.recorder,
    owner: { display: 'Incident management' },
    authoredOn: reportedAt,
    restriction: { period: { end: reviewDue } },
    note: [note(`Reported${input.recorder?.display ? ` by ${input.recorder.display}` : ''}. ${critical ? 'Critical' : 'Non-critical'} incident; assign an investigator by the review deadline.`, input.recorder, reportedAt)],
  });

  const alerts: Task[] = [];
  const participant = participantOf(incident);
  if (critical && participant) {
    const episode = await medplum.searchOne('EpisodeOfCare', { patient: participant.reference as string, status: 'active,waitlist' });
    if (episode?.careManager) {
      alerts.push(await medplum.createResource<Task>({
        resourceType: 'Task',
        status: 'requested',
        intent: 'order',
        priority: 'urgent',
        code: taskCode(INC_TASK.ALERT, 'Critical incident alert'),
        description: `Critical incident ${number} reported for ${participant.display}: ${incidentType(incident)}`,
        focus: { reference: `AdverseEvent/${incident.id}`, display: number },
        for: participant,
        owner: episode.careManager as Task['owner'],
        authoredOn: reportedAt,
      }));
    }
  }
  return { incident, caseTask, alerts };
}

async function advance(medplum: MedplumClient, task: Task, stage: Stage, text: string, author: Reference<Practitioner> | undefined, patch: Partial<Task> = {}): Promise<Task> {
  const latest = await medplum.readResource('Task', task.id as string, { cache: 'no-cache' });
  return medplum.updateResource<Task>({
    ...latest,
    ...patch,
    businessStatus: { text: stage },
    lastModified: new Date().toISOString(),
    note: [...(latest.note ?? []), note(text, author)],
  });
}

/** Moves the case into investigation with an assigned investigator and the investigation deadline. */
export async function assignInvestigator(medplum: MedplumClient, task: Task, incident: AdverseEvent, investigator: Reference<Practitioner>, author?: Reference<Practitioner>): Promise<Task> {
  const { investigationDue } = deadlines(incident.recordedDate ?? task.authoredOn ?? new Date().toISOString(), isCritical(incident));
  return advance(medplum, task, 'Investigation', `Investigator assigned: ${investigator.display}.`, author, {
    status: 'in-progress',
    owner: investigator as Task['owner'],
    restriction: { period: { end: investigationDue } },
  });
}

/** Saves (or updates) the investigation / root-cause-analysis form for an incident. */
export async function saveInvestigation(medplum: MedplumClient, incident: AdverseEvent, response: QuestionnaireResponse, existing: QuestionnaireResponse | undefined, author?: Reference<Practitioner>): Promise<QuestionnaireResponse> {
  const resource: QuestionnaireResponse = {
    ...(existing ?? {}),
    ...response,
    id: existing?.id,
    meta: existing?.meta,
    subject: { reference: `AdverseEvent/${incident.id}`, display: incidentNumberOf(incident) },
    status: 'completed',
    authored: new Date().toISOString(),
    author: author as QuestionnaireResponse['author'],
  };
  return existing ? medplum.updateResource(resource) : medplum.createResource(resource);
}

export async function submitForClosure(medplum: MedplumClient, task: Task, author?: Reference<Practitioner>): Promise<Task> {
  return advance(medplum, task, 'Closure review', 'Investigation complete; submitted for closure review.', author, { owner: { display: 'Incident management' } });
}

export async function closeIncident(medplum: MedplumClient, task: Task, incident: AdverseEvent, outcome: { code: string; display: string }, summary: string, author?: Reference<Practitioner>): Promise<void> {
  await medplum.updateResource<AdverseEvent>({ ...incident, outcome: { coding: [{ system: INC_SYSTEMS.OUTCOME, code: outcome.code, display: outcome.display }], text: outcome.display } });
  await advance(medplum, task, 'Closed', `Closed. Outcome: ${outcome.display}. ${summary.trim()}`, author, { status: 'completed', restriction: undefined });
}

export async function addCorrectiveAction(medplum: MedplumClient, incident: AdverseEvent, action: { description: string; responsible: string; due: string }, author?: Reference<Practitioner>): Promise<Task> {
  return medplum.createResource<Task>({
    resourceType: 'Task',
    status: 'requested',
    intent: 'order',
    priority: 'routine',
    code: taskCode(INC_TASK.CORRECTIVE_ACTION, 'Corrective action'),
    description: action.description.trim(),
    focus: { reference: `AdverseEvent/${incident.id}`, display: incidentNumberOf(incident) },
    for: incident.subject,
    owner: { display: action.responsible.trim() },
    requester: author,
    authoredOn: new Date().toISOString(),
    restriction: { period: { end: new Date(`${action.due}T23:59:00`).toISOString() } },
  });
}

/** Files an uploaded attachment (already stored as a Binary) against the incident. */
export async function attachDocument(medplum: MedplumClient, incident: AdverseEvent, attachment: Attachment, description: string, author?: Reference<Practitioner>): Promise<AdverseEvent> {
  const doc = await medplum.createResource<DocumentReference>({
    resourceType: 'DocumentReference',
    status: 'current',
    type: { text: 'Incident documentation' },
    category: [{ text: 'Incident documentation' }],
    subject: participantOf(incident),
    date: new Date().toISOString(),
    author: author ? [author] : undefined,
    description: description || attachment.title,
    content: [{ attachment }],
    context: { related: [{ reference: `AdverseEvent/${incident.id}`, display: incidentNumberOf(incident) }] },
  });
  const latest = await medplum.readResource('AdverseEvent', incident.id as string, { cache: 'no-cache' });
  return medplum.updateResource<AdverseEvent>({ ...latest, referenceDocument: [...(latest.referenceDocument ?? []), { reference: `DocumentReference/${doc.id}`, display: doc.description }] });
}
