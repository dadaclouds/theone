import type { Questionnaire } from '@medplum/fhirtypes';
import { NS } from '../casemgmt/constants';

/**
 * Investigation and root-cause-analysis form. A FHIR Questionnaire, so DHS can change the
 * questions without code changes. Content is illustrative: align it with SD incident rules.
 */
export const INVESTIGATION_URL = `${NS}/Questionnaire/incident-investigation`;

const opts = (system: string, items: string[]) => items.map((display) => ({ valueCoding: { system, code: display.toLowerCase().replace(/[^a-z0-9]+/g, '-'), display } }));

export const INVESTIGATION_QUESTIONNAIRE: Questionnaire = {
  resourceType: 'Questionnaire',
  url: INVESTIGATION_URL,
  version: '0.1-demo',
  name: 'IncidentInvestigation',
  title: 'Incident investigation and root cause analysis',
  status: 'active',
  subjectType: ['AdverseEvent'],
  item: [
    {
      linkId: 'investigation', type: 'group', text: 'Investigation',
      item: [
        { linkId: 'summary', type: 'text', text: 'What happened (investigation findings)', required: true },
        { linkId: 'interviews', type: 'text', text: 'People interviewed' },
        { linkId: 'evidence', type: 'text', text: 'Evidence and records reviewed' },
        {
          linkId: 'finding', type: 'choice', text: 'Finding (for allegations of abuse, neglect or exploitation)',
          answerOption: opts(`${INVESTIGATION_URL}/finding`, ['Substantiated', 'Unsubstantiated', 'Inconclusive', 'Not applicable']),
        },
      ],
    },
    {
      linkId: 'rca', type: 'group', text: 'Root cause analysis',
      item: [
        {
          linkId: 'factors', type: 'choice', repeats: true, text: 'Contributing factors',
          answerOption: opts(`${INVESTIGATION_URL}/factor`, ['Staffing levels', 'Staff training', 'Communication', 'Policy or procedure', 'Physical environment', 'Equipment', 'Health or medical', 'Behavior support plan', 'Other']),
        },
        { linkId: 'root-cause', type: 'text', text: 'Root cause', required: true },
        { linkId: 'prevention', type: 'text', text: 'How recurrence will be prevented' },
      ],
    },
  ],
};
