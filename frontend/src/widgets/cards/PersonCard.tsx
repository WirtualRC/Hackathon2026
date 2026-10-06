import { Button, Stack, Text } from '@mantine/core';
import { IconFocus2 } from '@tabler/icons-react';
import { OUTDOOR_KEY } from '../../api/wsTypes';
import { useSceneStore } from '../../store/scene';
import type { DataSource } from '../../store/source';
import { useUiStore } from '../../store/ui';
import { CardRow } from './CardRow';

export function PersonCard({ id, source }: { id: number; source: DataSource }) {
  const employee = useSceneStore((s) => s.employeesById.get(id));
  const roomsById = useSceneStore((s) => s.roomsById);
  const buildingsById = useSceneStore((s) => s.buildingsById);
  if (!employee) return null;

  const key = source.employeeLocation(id);
  const room = key && key !== OUTDOOR_KEY ? roomsById.get(Number(key)) : undefined;
  const building = room ? buildingsById.get(room.building_id) : undefined;
  const where = room
    ? `${building?.code ?? ''} · ${room.name}, этаж ${room.floor}`
    : key === OUTDOOR_KEY
      ? 'На территории, вне зданий'
      : 'Не на территории';

  return (
    <Stack gap={8}>
      <Text size="sm" c="dimmed">
        {employee.position}
      </Text>
      <CardRow label="Отдел">{employee.department}</CardRow>
      <CardRow label="Где сейчас">{where}</CardRow>
      {room && (
        <Button
          size="xs"
          variant="light"
          leftSection={<IconFocus2 size={14} />}
          onClick={() => useUiStore.getState().focusObject({ kind: 'room', id: room.id })}
        >
          Показать помещение
        </Button>
      )}
    </Stack>
  );
}
