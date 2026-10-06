import { Group, Stack, Text } from '@mantine/core';
import { IconCheck, IconX } from '@tabler/icons-react';
import { accessDirectionRu, roomTypeRu } from '../../i18n/enums';
import { formatTime, shortName } from '../../lib/format';
import { useSceneStore } from '../../store/scene';
import type { DataSource } from '../../store/source';
import { useUiStore } from '../../store/ui';
import { CardRow } from './CardRow';

const MAX_PEOPLE = 10;
const MAX_EVENTS = 6;

export function RoomCard({ id, source }: { id: number; source: DataSource }) {
  const room = useSceneStore((s) => s.roomsById.get(id));
  const building = useSceneStore((s) => (room ? s.buildingsById.get(room.building_id) : undefined));
  const employeesById = useSceneStore((s) => s.employeesById);
  if (!room) return null;

  const people = source.presence().get(String(id)) ?? [];
  const events = source
    .recentEvents()
    .filter((e) => e.kind === 'access' && e.event.room_id === id)
    .slice(-MAX_EVENTS)
    .reverse();

  return (
    <Stack gap={8}>
      <Text size="sm" c="dimmed">
        {roomTypeRu[room.type]} · {room.code}
      </Text>
      <CardRow label="Здание">{building ? `${building.code}, этаж ${room.floor}` : '—'}</CardRow>
      <CardRow label="Людей">
        {people.length} из {room.capacity}
      </CardRow>
      {people.length > 0 && (
        <Stack gap={2}>
          {people.slice(0, MAX_PEOPLE).map((pid) => {
            const e = employeesById.get(pid);
            return (
              <Text
                key={pid}
                size="xs"
                style={{ cursor: 'pointer' }}
                onClick={() => useUiStore.getState().select({ kind: 'person', id: pid })}
              >
                {e ? `${shortName(e.full_name)} — ${e.position}` : `#${pid}`}
              </Text>
            );
          })}
          {people.length > MAX_PEOPLE && (
            <Text size="xs" c="dimmed">
              и ещё {people.length - MAX_PEOPLE}
            </Text>
          )}
        </Stack>
      )}
      {events.length > 0 && (
        <div>
          <Text size="xs" c="dimmed" mb={2}>
            Журнал доступа
          </Text>
          <Stack gap={2}>
            {events.map((e, i) => {
              if (e.kind !== 'access') return null;
              const emp = employeesById.get(e.event.employee_id);
              return (
                <Group key={i} gap={6} wrap="nowrap">
                  {e.event.granted ? (
                    <IconCheck size={12} color="var(--mantine-color-green-5)" />
                  ) : (
                    <IconX size={12} color="var(--mantine-color-red-5)" />
                  )}
                  <Text size="xs" c={e.event.granted ? undefined : 'red.4'} truncate>
                    {formatTime(e.ts)} · {accessDirectionRu[e.event.direction]} ·{' '}
                    {emp ? shortName(emp.full_name) : `#${e.event.employee_id}`}
                  </Text>
                </Group>
              );
            })}
          </Stack>
        </div>
      )}
    </Stack>
  );
}
