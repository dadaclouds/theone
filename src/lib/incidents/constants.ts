// Incident management constants.
//
// Incident types, notification parties and deadlines below are typical of HCBS / I/DD critical
// incident programs (CMS requires states to track abuse, neglect, exploitation and unexplained
// death). They are PLACEHOLDERS: confirm South Dakota's categories, timelines and reporting
// rules with DHS before production. Codes live in this application's own namespace.
import { NS } from '../casemgmt/constants';

export const INC_SYSTEMS = {
  INCIDENT_NUMBER: `${NS}/sid/incident-number`,
  ENTITY_GROUP: `${NS}/sid/entity-group`,
  INCIDENT_TYPE: `${NS}/CodeSystem/incident-type`,
  NOTIFICATION_PARTY: `${NS}/CodeSystem/incident-notification-party`,
  TASK: `${NS}/CodeSystem/incident-task`,
  SERIOUSNESS: 'http://terminology.hl7.org/CodeSystem/adverse-event-seriousness',
  SEVERITY: 'http://terminology.hl7.org/CodeSystem/adverse-event-severity',
  OUTCOME: 'http://terminology.hl7.org/CodeSystem/adverse-event-outcome',
  ORG_TYPE: 'http://terminology.hl7.org/CodeSystem/organization-type',
} as const;

export const INC_EXT = {
  PROVIDER_AGENCY: `${NS}/StructureDefinition/incident-provider-agency`,
  NARRATIVE: `${NS}/StructureDefinition/incident-narrative`,
  IMMEDIATE_ACTIONS: `${NS}/StructureDefinition/incident-immediate-actions`,
  INJURY: `${NS}/StructureDefinition/incident-injury`,
  NOTIFICATION: `${NS}/StructureDefinition/incident-notification`,
} as const;

export const INC_TASK = {
  CASE: 'incident-case',
  ALERT: 'incident-alert',
  CORRECTIVE_ACTION: 'incident-corrective-action',
} as const;

export interface IncidentType {
  readonly code: string;
  readonly display: string;
  /** Default classification; the reporter can still mark any incident critical. */
  readonly critical: boolean;
}

export const INCIDENT_TYPES: IncidentType[] = [
  { code: 'abuse', display: 'Alleged abuse', critical: true },
  { code: 'neglect', display: 'Alleged neglect', critical: true },
  { code: 'exploitation', display: 'Alleged exploitation', critical: true },
  { code: 'death', display: 'Death', critical: true },
  { code: 'serious-injury', display: 'Serious injury', critical: true },
  { code: 'restraint', display: 'Use of restraint or restrictive intervention', critical: true },
  { code: 'missing-person', display: 'Missing person or elopement', critical: true },
  { code: 'medication-error', display: 'Medication error', critical: false },
  { code: 'hospitalization', display: 'Unplanned hospitalization or ER visit', critical: false },
  { code: 'law-enforcement', display: 'Law enforcement involvement', critical: false },
  { code: 'environment', display: 'Unsafe environment or facility issue', critical: false },
  { code: 'other', display: 'Other', critical: false },
];

export const NOTIFICATION_PARTIES = [
  { code: 'guardian', display: 'Guardian or legal representative' },
  { code: 'case-manager', display: 'Case manager' },
  { code: 'division', display: 'Division (DHS)' },
  { code: 'protective-services', display: 'Adult or child protective services' },
  { code: 'law-enforcement', display: 'Law enforcement' },
  { code: 'physician', display: 'Physician or nurse' },
];

/**
 * Deadlines in hours from when the incident was reported (placeholders to confirm with DHS):
 * review = an investigator must be assigned; investigation = ready for closure review.
 */
export const DEADLINES = {
  critical: { reviewHours: 24, investigationHours: 30 * 24 },
  standard: { reviewHours: 72, investigationHours: 45 * 24 },
} as const;

/** Workflow stages, held as the case Task's businessStatus. */
export const STAGES = ['Reported', 'Investigation', 'Closure review', 'Closed'] as const;
export type Stage = (typeof STAGES)[number];

export const OUTCOMES = [
  { code: 'resolved', display: 'Resolved' },
  { code: 'recovering', display: 'Recovering' },
  { code: 'ongoing', display: 'Ongoing' },
  { code: 'resolvedWithSequelae', display: 'Resolved with lasting effects' },
  { code: 'fatal', display: 'Fatal' },
  { code: 'unknown', display: 'Unknown' },
];
