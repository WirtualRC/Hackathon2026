import {
  Badge,
  Button,
  Divider,
  Group,
  Stack,
  Table,
  Text,
  Textarea,
  ThemeIcon,
  Timeline,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconHistory, IconMapPin, IconUserCheck } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { addIncidentComment, INCIDENTS_QUERY_KEY, patchIncident } from '../api/incidents';
import type { IncidentDTO, IncidentStatus } from '../api/wsTypes';
import {
  incidentIcon,
  incidentSeverityRu,
  incidentStatusRu,
  incidentTypeRu,
} from '../i18n/incidents';
import { formatDateTime } from '../lib/format';
import { focusIncident } from '../scene/incidentFocus';
import { useAuthStore } from '../store/auth';
import { canHandleIncident, detailRows, incidentPlace, incidentTimeline } from '../store/incidents';
import { openReplayAt } from '../store/replay';
import { useSceneStore } from '../store/scene';
import { severityColors } from '../theme';

const HISTORY_LEAD_MS = 60_000;

interface IncidentDetailsProps {
  incident: IncidentDTO;
  /** Called with the server's version after every change. */
  onChange: (inc: IncidentDTO) => void;
}

/** Side panel of the incidents page: timeline, details, comments and actions. */
export function IncidentDetails({ incident: inc, onChange }: IncidentDetailsProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const scene = useSceneStore();
  const user = useAuthStore((s) => s.user);
  const [text, setText] = useState('');
  const Icon = incidentIcon[inc.type];
  const canAct = canHandleIncident(user?.role, inc.type);

  const done = (next: IncidentDTO) => {
    onChange(next);
    void queryClient.invalidateQueries({ queryKey: INCIDENTS_QUERY_KEY });
  };
  const fail = (err: Error) =>
    notifications.show({ color: 'red', title: 'Не удалось', message: err.message });

  const patch = useMutation({
    mutationFn: (body: { status?: IncidentStatus; assignee_user_id?: number | null }) =>
      patchIncident(inc.id, body),
    onSuccess: done,
    onError: fail,
  });
  const comment = useMutation({
    mutationFn: (value: string) => addIncidentComment(inc.id, value),
    onSuccess: (next) => {
      setText('');
      done(next);
    },
    onError: fail,
  });

  const showOnMap = () => {
    focusIncident(inc); // the camera picks the request up when the scene mounts
    void navigate('/');
  };
  const showInHistory = () => {
    void navigate('/');
    openReplayAt(inc.started_at - HISTORY_LEAD_MS);
    focusIncident(inc);
  };

  const assignee =
    inc.assignee_user_id === null
      ? 'не назначен'
      : inc.assignee_user_id === user?.id
        ? `${user.full_name} (вы)`
        : `пользователь #${inc.assignee_user_id}`;

  return (
    <Stack gap="md">
      <Group gap="sm" wrap="nowrap" align="flex-start">
        <ThemeIcon size="lg" variant="light" color={severityColors[inc.severity]}>
          <Icon size={20} />
        </ThemeIcon>
        <div style={{ minWidth: 0 }}>
          <Title order={4} lh={1.3}>
            {inc.title}
          </Title>
          <Text size="sm" c="dimmed">
            {incidentPlace(inc, scene)}
          </Text>
        </div>
      </Group>

      <Group gap={6}>
        <Badge color={severityColors[inc.severity]} variant="light">
          {incidentSeverityRu[inc.severity]}
        </Badge>
        <Badge variant="outline" color="gray">
          {incidentTypeRu[inc.type]}
        </Badge>
        <Badge variant="light" color={inc.status === 'resolved' ? 'gray' : 'blue'}>
          {incidentStatusRu[inc.status]}
        </Badge>
        {inc.details.condition_active === false && (
          <Badge variant="light" color="green">
            Условие устранено
          </Badge>
        )}
      </Group>

      <Group gap="xs">
        <Button
          size="xs"
          variant="light"
          leftSection={<IconMapPin size={14} />}
          onClick={showOnMap}
        >
          Показать на карте
        </Button>
        <Button
          size="xs"
          variant="light"
          color="yellow"
          leftSection={<IconHistory size={14} />}
          onClick={showInHistory}
        >
          Показать в истории
        </Button>
      </Group>

      {canAct && inc.status !== 'resolved' && (
        <Group gap="xs">
          {inc.status === 'new' && (
            <Button
              size="xs"
              loading={patch.isPending}
              onClick={() => patch.mutate({ status: 'acknowledged' })}
            >
              Принять
            </Button>
          )}
          <Button
            size="xs"
            variant="default"
            loading={patch.isPending}
            onClick={() => patch.mutate({ status: 'resolved' })}
          >
            Закрыть
          </Button>
          {user && inc.assignee_user_id !== user.id && (
            <Button
              size="xs"
              variant="subtle"
              leftSection={<IconUserCheck size={14} />}
              loading={patch.isPending}
              onClick={() => patch.mutate({ assignee_user_id: user.id })}
            >
              Взять себе
            </Button>
          )}
        </Group>
      )}

      <Text size="sm">
        <Text span c="dimmed">
          Ответственный:{' '}
        </Text>
        {assignee}
      </Text>

      <Divider label="Ход работы" labelPosition="left" />
      <Timeline
        active={incidentTimeline(inc).filter((s) => s.ts !== null).length - 1}
        bulletSize={14}
      >
        {incidentTimeline(inc).map((step) => (
          <Timeline.Item key={step.label} title={step.label}>
            <Text size="xs" c="dimmed">
              {step.ts === null ? '—' : formatDateTime(step.ts)}
              {step.after && ` · ${step.after}`}
            </Text>
          </Timeline.Item>
        ))}
      </Timeline>

      {Object.keys(inc.details).length > 0 && (
        <>
          <Divider label="Подробности" labelPosition="left" />
          <Table withRowBorders={false} verticalSpacing={2} fz="sm">
            <Table.Tbody>
              {detailRows(inc.details).map(([label, value]) => (
                <Table.Tr key={label}>
                  <Table.Td c="dimmed" w="45%">
                    {label}
                  </Table.Td>
                  <Table.Td>{value}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </>
      )}

      <Divider label={`Комментарии (${inc.comments.length})`} labelPosition="left" />
      <Stack gap={8}>
        {inc.comments.map((c) => (
          <div key={`${c.ts}:${c.user_id}`}>
            <Text size="xs" c="dimmed">
              {c.user_name} · {formatDateTime(c.ts)}
            </Text>
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {c.text}
            </Text>
          </div>
        ))}
        {canAct && (
          <>
            <Textarea
              placeholder="Комментарий"
              autosize
              minRows={2}
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.currentTarget.value)}
            />
            <Group justify="flex-end">
              <Button
                size="xs"
                disabled={!text.trim()}
                loading={comment.isPending}
                onClick={() => comment.mutate(text.trim())}
              >
                Добавить
              </Button>
            </Group>
          </>
        )}
      </Stack>
    </Stack>
  );
}
