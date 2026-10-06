import { Badge, Group, Stack, Text } from '@mantine/core';
import { sensorStatusRu, sensorTypeRu } from '../../i18n/enums';
import { formatSensorValue, num } from '../../lib/format';
import { sparklineOption, sparkPoints } from '../../lib/sparkline';
import { useSceneStore } from '../../store/scene';
import type { DataSource } from '../../store/source';
import { sensorStatusColors } from '../../theme';
import { Sparkline } from '../Sparkline';
import { CardRow } from './CardRow';

const SPARK_WINDOW_MS = 5 * 60_000;

const UNITS: Partial<Record<string, string>> = {
  climate: ' °C',
  storage_fill: ' %',
  energy_meter: ' кВт',
};

export function SensorCard({ id, source }: { id: number; source: DataSource }) {
  const dto = useSceneStore((s) => s.sensorsById.get(id));
  const building = useSceneStore((s) =>
    dto?.building_id != null ? s.buildingsById.get(dto.building_id) : undefined,
  );
  const room = useSceneStore((s) =>
    dto?.room_id != null ? s.roomsById.get(dto.room_id) : undefined,
  );
  const vehiclesById = useSceneStore((s) => s.vehiclesById);
  if (!dto) return null;

  const state = source.sensor(id);
  const status = state?.status ?? 'offline';
  const points = sparkPoints(source.sensorHistory(id), source.now(), SPARK_WINDOW_MS);
  const cfg = dto.config as Record<string, unknown>;
  const norm =
    dto.type === 'climate' && typeof cfg.min === 'number' && typeof cfg.max === 'number'
      ? `${num(cfg.min, 0)}…${num(cfg.max, 0)} °C`
      : dto.type === 'storage_fill' && typeof cfg.max_percent === 'number'
        ? `до ${cfg.max_percent} %`
        : null;

  return (
    <Stack gap={8}>
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm" c="dimmed">
          {sensorTypeRu[dto.type]} · {dto.code}
        </Text>
        <Badge color={sensorStatusColors[status]} variant="light">
          {sensorStatusRu[status]}
        </Badge>
      </Group>
      <Text size="lg" fw={700} c={sensorStatusColors[status]}>
        {formatSensorValue(dto.type, state, (vid) => vehiclesById.get(vid)?.code)}
      </Text>
      <CardRow label="Здание">{building ? `${building.code} · ${building.name}` : '—'}</CardRow>
      <CardRow label="Помещение">
        {room ? `${room.name}, этаж ${room.floor}` : dto.floor === 0 ? 'Улица' : '—'}
      </CardRow>
      {norm && <CardRow label="Норма">{norm}</CardRow>}
      {points.length > 1 && (
        <div>
          <Text size="xs" c="dimmed">
            Последние 5 минут
          </Text>
          <Sparkline
            option={sparklineOption(points, sensorStatusColors[status], {
              unit: UNITS[dto.type],
            })}
            height={56}
          />
        </div>
      )}
    </Stack>
  );
}
