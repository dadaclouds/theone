import type { AdverseEvent, Task } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import { useAsync } from '../../lib/hooks';
import { INC_SYSTEMS, INC_TASK } from '../../lib/incidents/constants';

export interface IncidentRow {
  incident: AdverseEvent;
  caseTask?: Task;
}

/**
 * Loads incidents with their case Tasks. `subject` narrows to one participant.
 * Filtering by provider agency happens in the app: the agency link is an extension, which
 * standard FHIR search cannot query (add a custom SearchParameter before large volumes).
 */
export function useIncidents(subject?: string): { rows: IncidentRow[] | undefined; reload: () => void } {
  const medplum = useMedplum();
  const { data, reload } = useAsync(async () => {
    const opts = { cache: 'no-cache' as const };
    const [incidents, tasks] = await Promise.all([
      medplum.searchResources('AdverseEvent', { ...(subject ? { subject } : {}), _sort: '-date', _count: '500' }, opts),
      medplum.searchResources('Task', { code: `${INC_SYSTEMS.TASK}|${INC_TASK.CASE}`, ...(subject ? { subject } : {}), _count: '1000' }, opts),
    ]);
    const byFocus = new Map(tasks.map((t) => [t.focus?.reference, t]));
    return incidents.map((incident) => ({ incident, caseTask: byFocus.get(`AdverseEvent/${incident.id}`) }));
  }, [medplum, subject]);
  return { rows: data, reload };
}
