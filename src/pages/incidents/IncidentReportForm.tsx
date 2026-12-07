import { Alert, Button, Checkbox, Divider, Grid, Group, SegmentedControl, Select, Stack, Switch, TagsInput, Text, Textarea, TextInput } from '@mantine/core';
import type { Location, Organization, Patient, Practitioner, Reference } from '@medplum/fhirtypes';
import { useMedplum, useMedplumProfile } from '@medplum/react';
import { useState } from 'react';
import { PatientSearch } from '../../components/PatientSearch';
import { notifyError, notifySuccess } from '../../components/notify';
import { notifyCountsChanged } from '../../components/Shell';
import { fromDateTimeLocalInput, patientName, profileDisplay, toDateTimeLocalInput } from '../../lib/fhir';
import { useAsync } from '../../lib/hooks';
import { INC_SYSTEMS, INCIDENT_TYPES, NOTIFICATION_PARTIES } from '../../lib/incidents/constants';
import { reportIncident } from '../../lib/incidents/workflow';

interface Props {
  readonly participant?: Reference<Patient>;
  readonly onSaved: (incidentId: string) => void;
}

/** Initial incident report: who or what it concerns, what happened, and who was notified. */
export function IncidentReportForm({ participant: fixedParticipant, onSaved }: Props) {
  const medplum = useMedplum();
  const profile = useMedplumProfile();
  const [linkKind, setLinkKind] = useState<'participant' | 'entity'>('participant');
  const [participant, setParticipant] = useState<Reference<Patient> | undefined>(fixedParticipant);
  const [agencyId, setAgencyId] = useState<string | null>(null);
  const [newAgency, setNewAgency] = useState('');
  const [siteId, setSiteId] = useState<string | null>(null);
  const [newSite, setNewSite] = useState('');
  const [typeCode, setTypeCode] = useState<string | null>(null);
  const [critical, setCritical] = useState(false);
  const [actuality, setActuality] = useState<'actual' | 'potential'>('actual');
  const [severity, setSeverity] = useState<string | null>('moderate');
  const [occurred, setOccurred] = useState(toDateTimeLocalInput(undefined));
  const [discovered, setDiscovered] = useState('');
  const [narrative, setNarrative] = useState('');
  const [actions, setActions] = useState('');
  const [injury, setInjury] = useState(false);
  const [staff, setStaff] = useState<string[]>([]);
  const [notified, setNotified] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const { data, reload } = useAsync(async () => {
    const [agencies, sites] = await Promise.all([
      medplum.searchResources('Organization', { type: `${INC_SYSTEMS.ORG_TYPE}|prov`, _count: '200', _sort: 'name' }, { cache: 'no-cache' }),
      medplum.searchResources('Location', { _count: '500' }, { cache: 'no-cache' }),
    ]);
    return { agencies, sites };
  }, [medplum]);
  const sites = (data?.sites ?? []).filter((l) => agencyId && l.managingOrganization?.reference === `Organization/${agencyId}`);
  const isEntity = !fixedParticipant && linkKind === 'entity';

  const addAgency = async (): Promise<void> => {
    try {
      const org = await medplum.createResource<Organization>({
        resourceType: 'Organization', active: true, name: newAgency.trim(),
        type: [{ coding: [{ system: INC_SYSTEMS.ORG_TYPE, code: 'prov', display: 'Healthcare Provider' }], text: 'Provider agency' }],
      });
      setNewAgency(''); reload(); setAgencyId(org.id as string); setSiteId(null);
    } catch (err) { notifyError(err); }
  };
  const addSite = async (): Promise<void> => {
    try {
      const org = data?.agencies.find((a) => a.id === agencyId);
      const loc = await medplum.createResource<Location>({ resourceType: 'Location', status: 'active', name: newSite.trim(), managingOrganization: { reference: `Organization/${agencyId}`, display: org?.name } });
      setNewSite(''); reload(); setSiteId(loc.id as string);
    } catch (err) { notifyError(err); }
  };

  const missing = [
    !isEntity && !participant && 'participant',
    isEntity && !agencyId && 'provider agency',
    !typeCode && 'incident type',
    !narrative.trim() && 'description',
  ].filter(Boolean) as string[];

  const submit = async (): Promise<void> => {
    setSaving(true);
    try {
      const agency = data?.agencies.find((a) => a.id === agencyId);
      const site = data?.sites.find((l) => l.id === siteId);
      const recorder = profile?.resourceType === 'Practitioner' ? ({ reference: `Practitioner/${profile.id}`, display: profileDisplay(profile) } as Reference<Practitioner>) : undefined;
      const now = new Date().toISOString();
      const { incident, alerts } = await reportIncident(medplum, {
        participant: isEntity ? undefined : participant,
        agency: agency ? { reference: `Organization/${agency.id}`, display: agency.name } : undefined,
        site: site ? { reference: `Location/${site.id}`, display: site.name } : undefined,
        typeCode: typeCode as string,
        critical,
        severity: (severity ?? 'moderate') as 'moderate',
        actuality,
        occurred: fromDateTimeLocalInput(occurred),
        discovered: discovered ? fromDateTimeLocalInput(discovered) : undefined,
        narrative,
        immediateActions: actions,
        injury,
        staffInvolved: staff,
        notifications: notified.map((party) => ({ party, at: now })),
        recorder,
      });
      notifySuccess(`${incident.identifier?.value} reported${alerts.length ? ' and the case manager alerted' : ''}`);
      notifyCountsChanged();
      onSaved(incident.id as string);
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack>
      {fixedParticipant ? (
        <Text size="sm">Participant: <b>{fixedParticipant.display}</b></Text>
      ) : (
        <>
          <SegmentedControl value={linkKind} onChange={(v) => setLinkKind(v as 'participant')} data={[{ value: 'participant', label: 'About a participant' }, { value: 'entity', label: 'About a provider agency or site' }]} />
          {linkKind === 'participant' && (participant ? (
            <Group justify="space-between"><Text size="sm">Participant: <b>{participant.display}</b></Text><Button size="xs" variant="subtle" onClick={() => setParticipant(undefined)}>Change</Button></Group>
          ) : (
            <PatientSearch label="Participant" onSelect={(p) => setParticipant({ reference: `Patient/${p.id}`, display: patientName(p) })} />
          ))}
        </>
      )}
      <Grid>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Select
            label={isEntity ? 'Provider agency' : 'Provider agency (optional)'}
            required={isEntity}
            searchable
            clearable
            data={(data?.agencies ?? []).map((a) => ({ value: a.id as string, label: a.name ?? '' }))}
            value={agencyId}
            onChange={(v) => { setAgencyId(v); setSiteId(null); }}
            comboboxProps={{ withinPortal: true }}
          />
          <Group gap="xs" mt={4} align="flex-end" wrap="nowrap">
            <TextInput size="xs" style={{ flex: 1 }} placeholder="Add a new agency" aria-label="New agency name" value={newAgency} onChange={(e) => setNewAgency(e.currentTarget.value)} />
            <Button size="xs" variant="light" disabled={!newAgency.trim()} onClick={addAgency}>Add</Button>
          </Group>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Select label="Site (optional)" clearable disabled={!agencyId} data={sites.map((l) => ({ value: l.id as string, label: l.name ?? '' }))} value={siteId} onChange={setSiteId} comboboxProps={{ withinPortal: true }} />
          <Group gap="xs" mt={4} align="flex-end" wrap="nowrap">
            <TextInput size="xs" style={{ flex: 1 }} placeholder="Add a new site" aria-label="New site name" disabled={!agencyId} value={newSite} onChange={(e) => setNewSite(e.currentTarget.value)} />
            <Button size="xs" variant="light" disabled={!agencyId || !newSite.trim()} onClick={addSite}>Add</Button>
          </Group>
        </Grid.Col>
      </Grid>
      <Divider />
      <Grid>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Select
            label="Incident type"
            required
            data={INCIDENT_TYPES.map((t) => ({ value: t.code, label: t.display }))}
            value={typeCode}
            onChange={(v) => { setTypeCode(v); setCritical(INCIDENT_TYPES.find((t) => t.code === v)?.critical ?? false); }}
            comboboxProps={{ withinPortal: true }}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Select label="Severity" data={[{ value: 'mild', label: 'Mild' }, { value: 'moderate', label: 'Moderate' }, { value: 'severe', label: 'Severe' }]} value={severity} onChange={setSeverity} comboboxProps={{ withinPortal: true }} />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Switch mt="sm" label="Critical incident (shorter deadlines, alerts the case manager)" checked={critical} onChange={(e) => setCritical(e.currentTarget.checked)} />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <SegmentedControl mt={4} fullWidth value={actuality} onChange={(v) => setActuality(v as 'actual')} data={[{ value: 'actual', label: 'Occurred' }, { value: 'potential', label: 'Near miss' }]} />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <TextInput label="When it happened" type="datetime-local" value={occurred} onChange={(e) => setOccurred(e.currentTarget.value)} />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <TextInput label="When it was discovered (if later)" type="datetime-local" value={discovered} onChange={(e) => setDiscovered(e.currentTarget.value)} />
        </Grid.Col>
      </Grid>
      <Textarea label="What happened" required autosize minRows={3} value={narrative} onChange={(e) => setNarrative(e.currentTarget.value)} />
      <Textarea label="Immediate actions taken" autosize minRows={2} value={actions} onChange={(e) => setActions(e.currentTarget.value)} />
      <Group grow align="flex-start">
        <TagsInput label="Staff involved or witnesses" placeholder="Type a name and press Enter" value={staff} onChange={setStaff} />
        <Switch mt="xl" label="Injury occurred" checked={injury} onChange={(e) => setInjury(e.currentTarget.checked)} />
      </Group>
      <Checkbox.Group label="Notified so far" value={notified} onChange={setNotified}>
        <Group mt={6} gap="md">{NOTIFICATION_PARTIES.map((p) => <Checkbox key={p.code} value={p.code} label={p.display} />)}</Group>
      </Checkbox.Group>
      {critical && <Alert color="red">Critical incident: an investigator must be assigned within 24 hours (placeholder timeline; confirm with DHS).</Alert>}
      <Group justify="space-between">
        <Text size="xs" c="dimmed">{missing.length ? `Still needed: ${missing.join(', ')}` : 'Ready to submit'}</Text>
        <Button color="red" onClick={submit} loading={saving} disabled={missing.length > 0}>Submit incident report</Button>
      </Group>
    </Stack>
  );
}
