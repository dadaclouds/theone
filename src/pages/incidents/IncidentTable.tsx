import { Badge, Table, Text } from '@mantine/core';
import { useNavigate } from 'react-router';
import { EmptyState } from '../../components/common';
import { formatDateTime } from '../../lib/fhir';
import { incidentNumberOf, incidentType, isCritical, isOpen, isOverdue, linkedLabel, stageOf } from '../../lib/incidents/model';
import type { IncidentRow } from './useIncidents';

const STAGE_COLOR: Record<string, string> = { Reported: 'orange', Investigation: 'blue', 'Closure review': 'grape', Closed: 'gray' };

export function IncidentTable({ rows, hideLinked }: { rows: IncidentRow[]; hideLinked?: boolean }) {
  const navigate = useNavigate();
  if (rows.length === 0) return <EmptyState>No incidents</EmptyState>;
  return (
    <Table.ScrollContainer minWidth={900}>
      <Table highlightOnHover verticalSpacing="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Incident</Table.Th><Table.Th>Occurred</Table.Th><Table.Th>Type</Table.Th>
            {!hideLinked && <Table.Th>Linked to</Table.Th>}
            <Table.Th>Stage</Table.Th><Table.Th>Assigned</Table.Th><Table.Th>Due</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map(({ incident, caseTask }) => {
            const overdue = isOverdue(caseTask);
            const stage = stageOf(caseTask);
            return (
              <Table.Tr key={incident.id} className="clickable-row" onClick={() => navigate(`/incidents/${incident.id}`)} data-testid="incident-row">
                <Table.Td>
                  <Text size="sm" fw={600}>{incidentNumberOf(incident)}</Text>
                  {isCritical(incident) && <Badge size="xs" color="red">Critical</Badge>}
                </Table.Td>
                <Table.Td><Text size="sm">{formatDateTime(incident.date)}</Text></Table.Td>
                <Table.Td><Text size="sm">{incidentType(incident)}</Text>{incident.actuality === 'potential' && <Text size="xs" c="dimmed">Near miss</Text>}</Table.Td>
                {!hideLinked && <Table.Td><Text size="sm">{linkedLabel(incident)}</Text>{incident.location?.display && <Text size="xs" c="dimmed">{incident.location.display}</Text>}</Table.Td>}
                <Table.Td miw={140}><Badge variant="light" color={STAGE_COLOR[stage]} style={{ maxWidth: 'none' }}>{stage}</Badge></Table.Td>
                <Table.Td><Text size="sm">{isOpen(caseTask) ? caseTask?.owner?.display : '–'}</Text></Table.Td>
                <Table.Td>
                  {isOpen(caseTask) && caseTask?.restriction?.period?.end ? (
                    <Text size="sm" c={overdue ? 'red' : undefined} fw={overdue ? 700 : undefined}>{overdue ? 'Overdue · ' : ''}{formatDateTime(caseTask.restriction.period.end)}</Text>
                  ) : <Text size="sm" c="dimmed">–</Text>}
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
