import { Badge, Button, Group, Stack, Text } from '@mantine/core';
import { IconDoorEnter, IconDoorExit } from '@tabler/icons-react';
import { buildingTypeRu, sensorStatusRu } from '../../i18n/enums';
import { useSceneStore } from '../../store/scene';
import { buildingStatuses } from '../../store/selectors';
import type { DataSource } from '../../store/source';
import { useUiStore } from '../../store/ui';
import { sensorStatusColors } from '../../theme';
import { CardRow } from './CardRow';

export function BuildingCard({ id, source }: { id: number; source: DataSource }) {
  const building = useSceneStore((s) => s.buildingsById.get(id));
  const sensorsByBuilding = useSceneStore((s) => s.sensorsByBuilding);
  const roomsById = useSceneStore((s) => s.roomsById);
  const focused = useUiStore((s) => s.focusedBuildingId === id);
  if (!building) return null;

  const status = buildingStatuses(source, {
    buildings: [building],
    sensorsByBuilding,
    roomsById,
  }).get(id);
  const sensors = sensorsByBuilding.get(id)?.length ?? 0;
  const ok = sensors - (status ? status.alarms + status.warnings + status.offline : 0);

  return (
    <Stack gap={8}>
      <Text size="sm" c="dimmed">
        {buildingTypeRu[building.type]} · {building.floors}{' '}
        {building.floors === 1 ? 'этаж' : building.floors < 5 ? 'этажа' : 'этажей'}
      </Text>
      <CardRow label="Людей сейчас">{status?.people ?? 0}</CardRow>
      <CardRow label="Помещений">
        {building.rooms.filter((r) => r.type !== 'corridor').length}
      </CardRow>
      <div>
        <Text size="xs" c="dimmed" mb={4}>
          Датчики ({sensors})
        </Text>
        <Group gap={4}>
          {(
            [
              ['ok', ok],
              ['warning', status?.warnings ?? 0],
              ['alarm', status?.alarms ?? 0],
              ['offline', status?.offline ?? 0],
            ] as const
          )
            .filter(([, n]) => n > 0)
            .map(([st, n]) => (
              <Badge key={st} color={sensorStatusColors[st]} variant="light">
                {sensorStatusRu[st]}: {n}
              </Badge>
            ))}
        </Group>
      </div>
      {focused ? (
        <Button
          size="xs"
          variant="light"
          color="gray"
          leftSection={<IconDoorExit size={14} />}
          onClick={() => useUiStore.getState().exitBuilding()}
        >
          Выйти из здания
        </Button>
      ) : (
        <Button
          size="xs"
          leftSection={<IconDoorEnter size={14} />}
          onClick={() => useUiStore.getState().enterBuilding(id)}
        >
          Войти в здание
        </Button>
      )}
    </Stack>
  );
}
