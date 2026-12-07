import { Button, Card, Group, Modal, SegmentedControl, Select, SimpleGrid, Switch, Text, TextInput } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useMedplum } from '@medplum/react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/common';
import { useAsync } from '../../lib/hooks';
import { INC_SYSTEMS, INCIDENT_TYPES } from '../../lib/incidents/constants';
import { agencyOf, incidentNumberOf, isCritical, isOpen, isOverdue, linkedLabel } from '../../lib/incidents/model';
import { IncidentReportForm } from './IncidentReportForm';
import { IncidentTable } from './IncidentTable';
import { useIncidents } from './useIncidents';

export function IncidentsPage() {
  const medplum = useMedplum();
  const navigate = useNavigate();
  const { rows = [] } = useIncidents();
  const [reporting, setReporting] = useState(false);
  const [scope, setScope] = useState('open');
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [agency, setAgency] = useState<string | null>(null);
  const [type, setType] = useState<string | null>(null);
  const [text, setText] = useState('');

  const { data: agencies = [] } = useAsync(
    () => medplum.searchResources('Organization', { type: `${INC_SYSTEMS.ORG_TYPE}|prov`, _count: '200', _sort: 'name' }),
    [medplum]
  );

  const open = rows.filter((r) => isOpen(r.caseTask));
  const shown = useMemo(() => rows.filter((r) => {
    if (scope === 'open' && !isOpen(r.caseTask)) return false;
    if (scope === 'closed' && isOpen(r.caseTask)) return false;
    if (criticalOnly && !isCritical(r.incident)) return false;
    if (agency && agencyOf(r.incident)?.reference !== `Organization/${agency}`) return false;
    if (type && r.incident.event?.coding?.[0]?.code !== type) return false;
    const q = text.trim().toLowerCase();
    return !q || `${incidentNumberOf(r.incident)} ${linkedLabel(r.incident)}`.toLowerCase().includes(q);
  }), [rows, scope, criticalOnly, agency, type, text]);

  const stat = (label: string, value: number, color?: string) => (
    <Card withBorder padding="md"><Text size="xs" c="dimmed" tt="uppercase" fw={600}>{label}</Text><Text fw={700} size="xl" c={color}>{value}</Text></Card>
  );

  return (
    <>
      <PageHeader
        title="Incidents"
        subtitle="Critical and general incident reporting, investigation and review"
        actions={<Button color="red" leftSection={<IconAlertTriangle size={16} />} onClick={() => setReporting(true)}>Report incident</Button>}
      />
      <SimpleGrid cols={{ base: 2, md: 4 }} mb="md">
        {stat('Open', open.length)}
        {stat('Critical open', open.filter((r) => isCritical(r.incident)).length, 'red')}
        {stat('Overdue', open.filter((r) => isOverdue(r.caseTask)).length, 'red')}
        {stat('Entity incidents open', open.filter((r) => !r.incident.subject.reference?.startsWith('Patient/')).length)}
      </SimpleGrid>
      <Card withBorder>
        <Group mb="sm" wrap="wrap">
          <SegmentedControl value={scope} onChange={setScope} data={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }, { value: 'all', label: 'All' }]} />
          <TextInput placeholder="Search number or name" aria-label="Search incidents" value={text} onChange={(e) => setText(e.currentTarget.value)} w={200} />
          <Select placeholder="All agencies" aria-label="Filter by agency" clearable data={agencies.map((a) => ({ value: a.id as string, label: a.name ?? '' }))} value={agency} onChange={setAgency} w={220} />
          <Select placeholder="All types" aria-label="Filter by type" clearable data={INCIDENT_TYPES.map((t) => ({ value: t.code, label: t.display }))} value={type} onChange={setType} w={240} />
          <Switch label="Critical only" checked={criticalOnly} onChange={(e) => setCriticalOnly(e.currentTarget.checked)} />
        </Group>
        <IncidentTable rows={shown} />
      </Card>
      <Modal opened={reporting} onClose={() => setReporting(false)} title="Report an incident" size="xl">
        {reporting && <IncidentReportForm onSaved={(id) => { setReporting(false); navigate(`/incidents/${id}`); }} />}
      </Modal>
    </>
  );
}
