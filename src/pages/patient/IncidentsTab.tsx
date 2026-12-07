import { Button, Card, Group, Modal, Text } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { IncidentReportForm } from '../incidents/IncidentReportForm';
import { IncidentTable } from '../incidents/IncidentTable';
import { useIncidents } from '../incidents/useIncidents';
import { useChart } from './PatientContext';

export function IncidentsTab() {
  const navigate = useNavigate();
  const { patientRef } = useChart();
  const { rows = [] } = useIncidents(patientRef.reference as string);
  const [reporting, setReporting] = useState(false);
  return (
    <Card withBorder>
      <Group justify="space-between" mb="sm">
        <Text size="sm" c="dimmed">{rows.length} incident(s) involving this participant</Text>
        <Button color="red" leftSection={<IconAlertTriangle size={16} />} onClick={() => setReporting(true)}>Report incident</Button>
      </Group>
      <IncidentTable rows={rows} hideLinked />
      <Modal opened={reporting} onClose={() => setReporting(false)} title="Report an incident" size="xl">
        {reporting && <IncidentReportForm participant={patientRef} onSaved={(id) => { setReporting(false); navigate(`/incidents/${id}`); }} />}
      </Modal>
    </Card>
  );
}
