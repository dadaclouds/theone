import { Alert, Anchor, Badge, Button, Card, Center, Checkbox, Grid, Group, Loader, Modal, Select, Stack, Stepper, Table, Text, Textarea, TextInput, Timeline, Title } from '@mantine/core';
import { IconCheck, IconPaperclip, IconPlus } from '@tabler/icons-react';
import type { AdverseEvent, Attachment, Practitioner, Questionnaire, QuestionnaireResponse, Reference, Task } from '@medplum/fhirtypes';
import { AttachmentButton, QuestionnaireForm, useMedplum, useMedplumProfile } from '@medplum/react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { EmptyState, SectionCard } from '../../components/common';
import { notifyError, notifySuccess } from '../../components/notify';
import { notifyCountsChanged } from '../../components/Shell';
import { formatDate, formatDateTime, profileDisplay, toLocalDateString } from '../../lib/fhir';
import { useAsync } from '../../lib/hooks';
import { INC_EXT, INC_SYSTEMS, INC_TASK, OUTCOMES, STAGES } from '../../lib/incidents/constants';
import { INVESTIGATION_QUESTIONNAIRE, INVESTIGATION_URL } from '../../lib/incidents/investigation';
import { agencyOf, extValue, incidentNumberOf, incidentType, isCritical, isOverdue, narrative, notificationsOf, participantOf, stageOf } from '../../lib/incidents/model';
import { addCorrectiveAction, assignInvestigator, attachDocument, closeIncident, saveInvestigation, submitForClosure } from '../../lib/incidents/workflow';

export function IncidentDetailPage() {
  const medplum = useMedplum();
  const profile = useMedplumProfile();
  const { incidentId = '' } = useParams();
  const me = profile?.resourceType === 'Practitioner' ? ({ reference: `Practitioner/${profile.id}`, display: profileDisplay(profile) } as Reference<Practitioner>) : undefined;

  const { data, reload } = useAsync(async () => {
    const opts = { cache: 'no-cache' as const };
    const incident = await medplum.readResource('AdverseEvent', incidentId, opts);
    const focus = `AdverseEvent/${incidentId}`;
    const [tasks, responses, documents] = await Promise.all([
      medplum.searchResources('Task', { focus, _count: '100' }, opts),
      medplum.searchResources('QuestionnaireResponse', { subject: focus, questionnaire: INVESTIGATION_URL, _sort: '-_lastUpdated' }, opts),
      Promise.all((incident.referenceDocument ?? []).map((r) => medplum.readReference(r))),
    ]);
    const code = (t: Task) => t.code?.coding?.find((c) => c.system === INC_SYSTEMS.TASK)?.code;
    return {
      incident,
      caseTask: tasks.find((t) => code(t) === INC_TASK.CASE),
      actions: tasks.filter((t) => code(t) === INC_TASK.CORRECTIVE_ACTION),
      alerts: tasks.filter((t) => code(t) === INC_TASK.ALERT),
      investigation: responses[0],
      documents,
    };
  }, [medplum, incidentId]);

  if (!data) return <Center h={300}><Loader /></Center>;
  const { incident, caseTask, actions, alerts, investigation, documents } = data;
  const stage = stageOf(caseTask);
  const stageIndex = STAGES.indexOf(stage);
  const participant = participantOf(incident);
  const agency = agencyOf(incident);
  const overdue = isOverdue(caseTask);
  const done = () => { reload(); notifyCountsChanged(); };

  return (
    <Stack>
      <Card withBorder>
        <Group justify="space-between" align="flex-start">
          <div>
            <Group gap="xs">
              <Title order={3} data-testid="incident-number">{incidentNumberOf(incident)}</Title>
              {isCritical(incident) ? <Badge color="red">Critical</Badge> : <Badge color="gray" variant="light">Non-critical</Badge>}
              {incident.actuality === 'potential' && <Badge color="yellow" variant="light">Near miss</Badge>}
            </Group>
            <Text fw={500}>{incidentType(incident)}</Text>
            <Text size="sm" c="dimmed">Occurred {formatDateTime(incident.date)} · Reported {formatDateTime(incident.recordedDate)}{incident.recorder?.display ? ` by ${incident.recorder.display}` : ''}</Text>
          </div>
          <Stack gap={2} align="flex-end">
            <Badge size="lg" variant="light" data-testid="incident-stage">{stage}</Badge>
            {caseTask?.owner?.display && stage !== 'Closed' && <Text size="sm">Assigned: {caseTask.owner.display}</Text>}
            {caseTask?.restriction?.period?.end && (
              <Text size="sm" c={overdue ? 'red' : 'dimmed'} fw={overdue ? 700 : undefined}>{overdue ? 'Overdue: ' : 'Due '}{formatDateTime(caseTask.restriction.period.end)}</Text>
            )}
          </Stack>
        </Group>
        <Stepper active={stage === 'Closed' ? STAGES.length : stageIndex} size="xs" mt="md" allowNextStepsSelect={false}>
          {STAGES.map((s) => <Stepper.Step key={s} label={s} />)}
        </Stepper>
      </Card>

      <Grid>
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Stack>
            <SectionCard title="What happened">
              <Text size="sm" className="prewrap" data-testid="incident-narrative">{narrative(incident)}</Text>
              {extValue(incident, INC_EXT.IMMEDIATE_ACTIONS)?.valueString && (
                <Text size="sm" mt="sm"><b>Immediate actions:</b> {extValue(incident, INC_EXT.IMMEDIATE_ACTIONS)?.valueString}</Text>
              )}
            </SectionCard>
            <StageActions incident={incident} caseTask={caseTask} investigation={investigation} actions={actions} me={me} onChanged={done} />
            <CorrectiveActions incident={incident} actions={actions} me={me} closed={stage === 'Closed'} onChanged={done} />
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Stack>
            <SectionCard title="Linked to" data-testid="incident-links">
              <Table withRowBorders={false} verticalSpacing={4}>
                <Table.Tbody>
                  <Table.Tr><Table.Td c="dimmed" w={130}>Participant</Table.Td><Table.Td>{participant ? <ParticipantLink participant={participant} /> : 'None (entity incident)'}</Table.Td></Table.Tr>
                  <Table.Tr><Table.Td c="dimmed">Provider agency</Table.Td><Table.Td>{agency?.display ?? '–'}</Table.Td></Table.Tr>
                  <Table.Tr><Table.Td c="dimmed">Site</Table.Td><Table.Td>{incident.location?.display ?? '–'}</Table.Td></Table.Tr>
                  <Table.Tr><Table.Td c="dimmed">Severity</Table.Td><Table.Td>{incident.severity?.coding?.[0]?.display}</Table.Td></Table.Tr>
                  <Table.Tr><Table.Td c="dimmed">Injury</Table.Td><Table.Td>{extValue(incident, INC_EXT.INJURY)?.valueBoolean ? 'Yes' : 'No'}</Table.Td></Table.Tr>
                  {incident.detected && <Table.Tr><Table.Td c="dimmed">Discovered</Table.Td><Table.Td>{formatDateTime(incident.detected)}</Table.Td></Table.Tr>}
                  <Table.Tr><Table.Td c="dimmed">Staff / witnesses</Table.Td><Table.Td>{incident.contributor?.map((c) => c.display).join(', ') || '–'}</Table.Td></Table.Tr>
                  {incident.outcome && <Table.Tr><Table.Td c="dimmed">Outcome</Table.Td><Table.Td>{incident.outcome.text}</Table.Td></Table.Tr>}
                </Table.Tbody>
              </Table>
            </SectionCard>
            <SectionCard title="Notifications">
              {notificationsOf(incident).length === 0 ? <EmptyState>No notifications recorded</EmptyState> : (
                <Stack gap={4}>{notificationsOf(incident).map((n) => <Group key={n.party} justify="space-between"><Text size="sm">{n.display}</Text><Text size="xs" c="dimmed">{formatDateTime(n.at)}</Text></Group>)}</Stack>
              )}
              {alerts.length > 0 && <Text size="xs" c="dimmed" mt="xs">Alert sent to {alerts.map((a) => a.owner?.display).join(', ')}.</Text>}
            </SectionCard>
            <Attachments incident={incident} documents={documents} me={me} onChanged={done} />
            <SectionCard title="Case history">
              <Timeline bulletSize={14} lineWidth={2}>
                {(caseTask?.note ?? []).map((n, i) => (
                  <Timeline.Item key={i} title={<Text size="xs" c="dimmed">{formatDateTime(n.time)}{n.authorReference?.display ? ` · ${n.authorReference.display}` : ''}</Text>}>
                    <Text size="sm">{n.text}</Text>
                  </Timeline.Item>
                ))}
              </Timeline>
            </SectionCard>
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}

function ParticipantLink({ participant }: { participant: Reference }) {
  const navigate = useNavigate();
  return <Anchor size="sm" onClick={() => navigate(`/patients/${participant.reference?.split('/')[1]}/incidents`)}>{participant.display}</Anchor>;
}

function StageActions({ incident, caseTask, investigation, actions, me, onChanged }: {
  incident: AdverseEvent; caseTask?: Task; investigation?: QuestionnaireResponse; actions: Task[]; me?: Reference<Practitioner>; onChanged: () => void;
}) {
  const medplum = useMedplum();
  const [investigator, setInvestigator] = useState<string | null>(null);
  const [form, setForm] = useState<Questionnaire>();
  const [outcome, setOutcome] = useState<string | null>('resolved');
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: practitioners = [] } = useAsync(() => medplum.searchResources('Practitioner', { _count: '200' }), [medplum]);
  const stage = stageOf(caseTask);
  if (!caseTask) return <Alert color="yellow">This incident has no workflow record.</Alert>;

  const run = async (fn: () => Promise<unknown>, message: string): Promise<void> => {
    setBusy(true);
    try { await fn(); notifySuccess(message); onChanged(); } catch (err) { notifyError(err); } finally { setBusy(false); }
  };
  const openActions = actions.filter((a) => a.status !== 'completed' && a.status !== 'cancelled');
  const rcaRequired = isCritical(incident);

  return (
    <SectionCard title={stage === 'Closed' ? 'Resolution' : `Next step: ${stage === 'Reported' ? 'assign an investigator' : stage === 'Investigation' ? 'investigate' : 'review and close'}`} data-testid="stage-actions">
      {stage === 'Reported' && (
        <Group align="flex-end">
          <Select style={{ flex: 1 }} label="Investigator" data={practitioners.map((p) => ({ value: p.id as string, label: profileDisplay(p) ?? '' }))} value={investigator} onChange={setInvestigator} comboboxProps={{ withinPortal: true }} />
          <Button loading={busy} disabled={!investigator} onClick={() => {
            const p = practitioners.find((x) => x.id === investigator);
            return run(() => assignInvestigator(medplum, caseTask, incident, { reference: `Practitioner/${p?.id}`, display: profileDisplay(p) }, me), 'Investigator assigned');
          }}>Assign and start investigation</Button>
        </Group>
      )}
      {(stage === 'Investigation' || stage === 'Closure review' || stage === 'Closed') && (
        <Stack gap="xs">
          <Group justify="space-between">
            <Text component="div" size="sm">Investigation and root cause analysis: {investigation ? <Badge color="green" variant="light">Completed {formatDate(investigation.authored)}</Badge> : <Badge color="gray" variant="light">Not started</Badge>}</Text>
            {stage !== 'Closed' && (
              <Button size="xs" variant="light" onClick={async () => setForm(await medplum.createResourceIfNoneExist(INVESTIGATION_QUESTIONNAIRE, `url=${INVESTIGATION_URL}`))}>
                {investigation ? 'Edit investigation' : 'Complete investigation'}
              </Button>
            )}
          </Group>
          {investigation && <InvestigationSummary response={investigation} />}
        </Stack>
      )}
      {stage === 'Investigation' && (
        <Group justify="flex-end" mt="sm">
          {rcaRequired && !investigation && <Text size="xs" c="dimmed">Critical incidents need a completed investigation first.</Text>}
          <Button loading={busy} disabled={rcaRequired && !investigation} onClick={() => run(() => submitForClosure(medplum, caseTask, me), 'Submitted for closure review')}>Submit for closure review</Button>
        </Group>
      )}
      {stage === 'Closure review' && (
        <Stack mt="sm">
          {openActions.length > 0 && <Alert color="orange">{openActions.length} corrective action(s) are still open. They stay tracked after closure.</Alert>}
          <Select label="Outcome" data={OUTCOMES.map((o) => ({ value: o.code, label: o.display }))} value={outcome} onChange={setOutcome} comboboxProps={{ withinPortal: true }} />
          <Textarea label="Closing summary" required autosize minRows={2} value={summary} onChange={(e) => setSummary(e.currentTarget.value)} />
          <Group justify="flex-end">
            <Button color="green" leftSection={<IconCheck size={16} />} loading={busy} disabled={!summary.trim()} onClick={() => {
              const o = OUTCOMES.find((x) => x.code === outcome) ?? OUTCOMES[0];
              return run(() => closeIncident(medplum, caseTask, incident, o, summary, me), 'Incident closed');
            }}>Close incident</Button>
          </Group>
        </Stack>
      )}
      {stage === 'Closed' && <Text size="sm" mt="xs">{caseTask.note?.[caseTask.note.length - 1]?.text}</Text>}
      <Modal opened={!!form} onClose={() => setForm(undefined)} title="Investigation and root cause analysis" size="xl">
        {form && (
          <QuestionnaireForm
            questionnaire={form}
            questionnaireResponse={investigation}
            onSubmit={(r) => { setForm(undefined); void run(() => saveInvestigation(medplum, incident, r, investigation, me), 'Investigation saved'); }}
            submitButtonText="Save investigation"
          />
        )}
      </Modal>
    </SectionCard>
  );
}

function InvestigationSummary({ response }: { response: QuestionnaireResponse }) {
  const flat = (items: QuestionnaireResponse['item'] = []): NonNullable<QuestionnaireResponse['item']> => items.flatMap((i) => [i, ...flat(i.item)]);
  const answer = (id: string) => flat(response.item).find((i) => i.linkId === id)?.answer?.map((a) => a.valueString ?? a.valueCoding?.display).filter(Boolean).join(', ');
  return (
    <Stack gap={4} data-testid="investigation-summary">
      {answer('finding') && <Text size="sm"><b>Finding:</b> {answer('finding')}</Text>}
      {answer('factors') && <Text size="sm"><b>Contributing factors:</b> {answer('factors')}</Text>}
      {answer('root-cause') && <Text size="sm"><b>Root cause:</b> {answer('root-cause')}</Text>}
      {answer('prevention') && <Text size="sm"><b>Prevention:</b> {answer('prevention')}</Text>}
    </Stack>
  );
}

function CorrectiveActions({ incident, actions, me, closed, onChanged }: { incident: AdverseEvent; actions: Task[]; me?: Reference<Practitioner>; closed: boolean; onChanged: () => void }) {
  const medplum = useMedplum();
  const [adding, setAdding] = useState(false);
  const [description, setDescription] = useState('');
  const [responsible, setResponsible] = useState('');
  const in30 = new Date(); in30.setDate(in30.getDate() + 30);
  const [due, setDue] = useState(toLocalDateString(in30));

  const add = async (): Promise<void> => {
    try {
      await addCorrectiveAction(medplum, incident, { description, responsible, due }, me);
      setAdding(false); setDescription(''); setResponsible('');
      notifySuccess('Corrective action added');
      onChanged();
    } catch (err) { notifyError(err); }
  };
  const complete = async (t: Task): Promise<void> => {
    try {
      await medplum.updateResource<Task>({ ...t, status: 'completed', lastModified: new Date().toISOString() });
      onChanged();
    } catch (err) { notifyError(err); }
  };

  return (
    <SectionCard title="Corrective actions" actions={!closed && <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setAdding(true)}>Add</Button>} data-testid="corrective-actions">
      {actions.length === 0 ? <EmptyState>No corrective actions</EmptyState> : (
        <Stack gap="xs">
          {actions.map((a) => (
            <Group key={a.id} justify="space-between" wrap="nowrap">
              <Checkbox
                checked={a.status === 'completed'}
                disabled={a.status === 'completed'}
                onChange={() => complete(a)}
                label={<><Text component="span" size="sm" display="block">{a.description}</Text><Text component="span" size="xs" c="dimmed" display="block">{a.owner?.display} · due {formatDate(a.restriction?.period?.end)}</Text></>}
              />
              {isOverdue(a) ? <Badge color="red" variant="light">Overdue</Badge> : a.status === 'completed' ? <Badge color="gray" variant="light">Completed</Badge> : <Badge color="blue" variant="light">Open</Badge>}
            </Group>
          ))}
        </Stack>
      )}
      <Modal opened={adding} onClose={() => setAdding(false)} title="Add corrective action">
        <Stack>
          <Textarea label="Action" required value={description} onChange={(e) => setDescription(e.currentTarget.value)} data-autofocus />
          <TextInput label="Responsible person or agency" required value={responsible} onChange={(e) => setResponsible(e.currentTarget.value)} />
          <TextInput label="Due date" type="date" value={due} onChange={(e) => setDue(e.currentTarget.value)} />
          <Group justify="flex-end"><Button onClick={add} disabled={!description.trim() || !responsible.trim() || !due}>Add action</Button></Group>
        </Stack>
      </Modal>
    </SectionCard>
  );
}

function Attachments({ incident, documents, me, onChanged }: { incident: AdverseEvent; documents: { id?: string; description?: string; content?: { attachment: Attachment }[]; date?: string }[]; me?: Reference<Practitioner>; onChanged: () => void }) {
  const medplum = useMedplum();
  const [uploading, setUploading] = useState(false);
  return (
    <SectionCard
      title="Documentation"
      actions={
        <AttachmentButton
          securityContext={{ reference: `AdverseEvent/${incident.id}` }}
          onUploadStart={() => setUploading(true)}
          onUploadError={(o) => { setUploading(false); notifyError(o); }}
          onUpload={async (a) => {
            try { await attachDocument(medplum, incident, a, a.title ?? 'Attachment', me); notifySuccess('Document attached'); onChanged(); } catch (err) { notifyError(err); } finally { setUploading(false); }
          }}
        >
          {(props) => <Button {...props} size="xs" variant="light" loading={uploading} leftSection={<IconPaperclip size={14} />}>Attach</Button>}
        </AttachmentButton>
      }
    >
      {documents.length === 0 ? <EmptyState>No documents attached</EmptyState> : (
        <Stack gap={4}>
          {documents.map((d) => (
            <Group key={d.id} justify="space-between">
              <Anchor size="sm" href={d.content?.[0]?.attachment?.url} target="_blank" rel="noreferrer">{d.description}</Anchor>
              <Text size="xs" c="dimmed">{formatDateTime(d.date)}</Text>
            </Group>
          ))}
        </Stack>
      )}
    </SectionCard>
  );
}
