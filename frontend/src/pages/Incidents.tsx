import {
  Badge,
  Center,
  Drawer,
  Group,
  Loader,
  MultiSelect,
  Paper,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { IconChevronDown, IconChevronUp, IconSelector } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { INCIDENTS_QUERY_KEY, useIncidents, type IncidentFilter } from '../api/incidents';
import { useSceneQuery } from '../api/scene';
import type { IncidentDTO, IncidentSeverity, IncidentStatus, IncidentType } from '../api/wsTypes';
import {
  incidentIcon,
  incidentSeverityRu,
  incidentStatusRu,
  incidentTypeRu,
} from '../i18n/incidents';
import { formatDateTime } from '../lib/format';
import { useAuthStore } from '../store/auth';
import { SECURITY_INCIDENT_TYPES, incidentPlace } from '../store/incidents';
import { useLiveStore } from '../store/live';
import { useSceneStore } from '../store/scene';
import { liveSource, useSourceVersion } from '../store/source';
import { severityColors } from '../theme';
import { IncidentDetails } from '../widgets/IncidentDetails';

const PERIODS = [
  { value: '1', label: '1 ч' },
  { value: '8', label: '8 ч' },
  { value: '24', label: 'Сутки' },
  { value: 'all', label: 'Всё' },
];

type SortKey = 'started_at' | 'severity' | 'status' | 'type';
const SEVERITY_ORDER: Record<IncidentSeverity, number> = { critical: 0, warning: 1, info: 2 };
const STATUS_ORDER: Record<IncidentStatus, number> = { new: 0, acknowledged: 1, resolved: 2 };

function compare(a: IncidentDTO, b: IncidentDTO, key: SortKey): number {
  switch (key) {
    case 'started_at':
      return a.started_at - b.started_at;
    case 'severity':
      return SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity];
    case 'status':
      return STATUS_ORDER[b.status] - STATUS_ORDER[a.status];
    case 'type':
      return incidentTypeRu[a.type].localeCompare(incidentTypeRu[b.type], 'ru');
  }
}

const options = <T extends string>(names: Record<T, string>, keep?: (v: T) => boolean) =>
  (Object.entries(names) as [T, string][])
    .filter(([value]) => !keep || keep(value))
    .map(([value, label]) => ({ value, label }));

/** Latest ts of an incident message in the live feed: changes when one arrives. */
function useLastIncidentEvent(): number {
  const { version } = useSourceVersion(2000);
  return useMemo(() => {
    void version;
    let last = 0;
    for (const e of liveSource.recentEvents())
      if (e.kind === 'incident') last = Math.max(last, e.ts);
    return last;
  }, [version]);
}

/** Incidents journal: filters, a sortable table and a details panel. */
export function IncidentsPage() {
  useSceneQuery();
  const scene = useSceneStore();
  const role = useAuthStore((s) => s.user?.role);
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<IncidentStatus[]>(['new', 'acknowledged']);
  const [types, setTypes] = useState<IncidentType[]>([]);
  const [severity, setSeverity] = useState<IncidentSeverity[]>([]);
  const [period, setPeriod] = useState('24');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({
    key: 'started_at',
    desc: true,
  });
  const [selected, setSelected] = useState<IncidentDTO | null>(null);

  // The window ends at the current sim time; it moves on each refetch.
  const lastEvent = useLastIncidentEvent();
  const filter: IncidentFilter = useMemo(() => {
    const now = useLiveStore.getState().clock.now();
    const hours = Number(period);
    return {
      status,
      type: types,
      severity,
      from: period === 'all' || !now ? undefined : now - hours * 3_600_000,
      limit: 500,
    };
  }, [status, types, severity, period]);
  const { data, isLoading, isError } = useIncidents(filter);

  // Any incident message over the WebSocket: refetch the list.
  useEffect(() => {
    if (lastEvent) void queryClient.invalidateQueries({ queryKey: INCIDENTS_QUERY_KEY });
  }, [lastEvent, queryClient]);

  const rows = useMemo(() => {
    const list = [...(data ?? [])];
    list.sort((a, b) => compare(a, b, sort.key) * (sort.desc ? -1 : 1));
    return list;
  }, [data, sort]);

  // Keep the open panel in sync with the refreshed list.
  const current = selected ? (rows.find((r) => r.id === selected.id) ?? selected) : null;

  const typeOptions = options(
    incidentTypeRu,
    (t) => role !== 'security' || SECURITY_INCIDENT_TYPES.has(t),
  );

  const header = (key: SortKey, label: string) => {
    const active = sort.key === key;
    const SortIcon = !active ? IconSelector : sort.desc ? IconChevronDown : IconChevronUp;
    return (
      <Table.Th>
        <UnstyledButton
          onClick={() => setSort({ key, desc: active ? !sort.desc : true })}
          style={{ display: 'flex', alignItems: 'center', gap: 4 }}
        >
          <Text size="sm" fw={600}>
            {label}
          </Text>
          <SortIcon size={14} />
        </UnstyledButton>
      </Table.Th>
    );
  };

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-end">
        <Title order={3}>Инциденты</Title>
        <SegmentedControl size="xs" data={PERIODS} value={period} onChange={setPeriod} />
      </Group>

      <Group gap="sm" align="flex-end">
        <MultiSelect
          label="Статус"
          w={340}
          data={options(incidentStatusRu)}
          value={status}
          onChange={(v) => setStatus(v as IncidentStatus[])}
          clearable
          placeholder="Все"
        />
        <MultiSelect
          label="Тип"
          w={360}
          data={typeOptions}
          value={types}
          onChange={(v) => setTypes(v as IncidentType[])}
          clearable
          searchable
          placeholder="Все"
        />
        <MultiSelect
          label="Важность"
          w={260}
          data={options(incidentSeverityRu)}
          value={severity}
          onChange={(v) => setSeverity(v as IncidentSeverity[])}
          clearable
          placeholder="Все"
        />
      </Group>

      <Paper withBorder radius="md" p={0}>
        {isLoading ? (
          <Center h={200}>
            <Loader />
          </Center>
        ) : isError ? (
          <Center h={200}>
            <Text c="red">Не удалось загрузить инциденты</Text>
          </Center>
        ) : rows.length === 0 ? (
          <Center h={200}>
            <Text c="dimmed">Инцидентов нет</Text>
          </Center>
        ) : (
          <Table highlightOnHover stickyHeader verticalSpacing="xs" data-testid="incidents-table">
            <Table.Thead>
              <Table.Tr>
                {header('started_at', 'Время')}
                {header('severity', 'Важность')}
                {header('type', 'Тип')}
                <Table.Th>Описание</Table.Th>
                <Table.Th>Место</Table.Th>
                {header('status', 'Статус')}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((inc) => {
                const Icon = incidentIcon[inc.type];
                return (
                  <Table.Tr
                    key={inc.id}
                    style={{ cursor: 'pointer' }}
                    bg={current?.id === inc.id ? 'var(--mantine-color-dark-5)' : undefined}
                    onClick={() => setSelected(inc)}
                  >
                    <Table.Td style={{ whiteSpace: 'nowrap' }}>
                      {formatDateTime(inc.started_at)}
                    </Table.Td>
                    <Table.Td>
                      <Badge size="sm" variant="light" color={severityColors[inc.severity]}>
                        {incidentSeverityRu[inc.severity]}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      <Group gap={6} wrap="nowrap">
                        <Icon size={16} color={severityColors[inc.severity]} />
                        <Text size="sm">{incidentTypeRu[inc.type]}</Text>
                      </Group>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" lineClamp={1}>
                        {inc.title}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" c="dimmed" lineClamp={1}>
                        {incidentPlace(inc, scene)}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Badge
                        size="sm"
                        variant={inc.status === 'new' ? 'filled' : 'light'}
                        color={inc.status === 'resolved' ? 'gray' : 'blue'}
                      >
                        {incidentStatusRu[inc.status]}
                      </Badge>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        )}
      </Paper>

      <Drawer
        opened={current !== null}
        onClose={() => setSelected(null)}
        position="right"
        size="md"
        title="Инцидент"
      >
        {current && <IncidentDetails incident={current} onChange={setSelected} />}
      </Drawer>
    </Stack>
  );
}
