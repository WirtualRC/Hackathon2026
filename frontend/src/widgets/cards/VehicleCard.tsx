import { ActionIcon, Badge, Button, Group, Progress, Stack, Text, Tooltip } from '@mantine/core';
import { IconFocus2, IconRoute, IconVideo } from '@tabler/icons-react';
import type { VehicleStatus } from '../../api/wsTypes';
import { energyTypeRu, vehicleStatusRu, vehicleTypeRu, zoneTypeRu } from '../../i18n/enums';
import { pointInPolygon } from '../../lib/polygon';
import { useSceneStore } from '../../store/scene';
import type { DataSource } from '../../store/source';
import { useUiStore } from '../../store/ui';
import { CardRow } from './CardRow';

const STATUS_COLOR: Record<VehicleStatus, string> = {
  moving: 'green',
  idle: 'yellow',
  loading: 'blue',
  offline: 'gray',
};

export function VehicleCard({ id, source }: { id: number; source: DataSource }) {
  const dto = useSceneStore((s) => s.vehiclesById.get(id));
  const zones = useSceneStore((s) => s.zones);
  const buildings = useSceneStore((s) => s.buildings);
  const following = useUiStore((s) => s.followVehicleId === id);
  const tracking = useUiStore((s) => s.trackVehicleId === id);
  if (!dto) return null;

  const buf = source.vehicleBuffer(id);
  const st = buf?.[buf.length - 1]?.state;
  const inZones = st
    ? zones.filter((z) => z.type !== 'speed_limit' && pointInPolygon(st.x, st.y, z.polygon))
    : [];
  const inside = st ? buildings.find((b) => pointInPolygon(st.x, st.y, b.footprint)) : undefined;

  return (
    <Stack gap={8}>
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm" c="dimmed">
          {vehicleTypeRu[dto.type]} · {dto.name}
        </Text>
        {st && (
          <Badge color={STATUS_COLOR[st.status]} variant="light">
            {vehicleStatusRu[st.status]}
          </Badge>
        )}
      </Group>
      <CardRow label="Госномер">{dto.plate}</CardRow>
      <CardRow label="Скорость">{st ? `${Math.round(st.speed)} км/ч` : '—'}</CardRow>
      <div>
        <Group justify="space-between">
          <Text size="xs" c="dimmed">
            {energyTypeRu[dto.energy_type]}
          </Text>
          <Text size="xs">{st ? `${Math.round(st.energy_level)} %` : '—'}</Text>
        </Group>
        <Progress
          value={st?.energy_level ?? 0}
          color={(st?.energy_level ?? 0) < 20 ? 'red' : 'teal'}
          size="sm"
          mt={4}
        />
      </div>
      <CardRow label="Где">
        {inside
          ? `${inside.code}, этаж ${st?.floor ?? 1}`
          : inZones.length
            ? inZones.map((z) => z.name || zoneTypeRu[z.type]).join(', ')
            : 'На территории'}
      </CardRow>
      <Group gap={6} wrap="nowrap">
        <Button
          flex={1}
          size="xs"
          variant={following ? 'filled' : 'light'}
          leftSection={<IconVideo size={14} />}
          onClick={() => useUiStore.getState().setFollow(following ? null : id)}
        >
          Следовать
        </Button>
        <Button
          flex={1}
          size="xs"
          variant={tracking ? 'filled' : 'light'}
          leftSection={<IconRoute size={14} />}
          onClick={() => useUiStore.getState().toggleTrack(id)}
        >
          Трек
        </Button>
        <Tooltip label="Показать на карте">
          <ActionIcon
            size={30}
            variant="light"
            color="gray"
            onClick={() => useUiStore.getState().flyToObject('vehicle', id)}
          >
            <IconFocus2 size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
    </Stack>
  );
}
