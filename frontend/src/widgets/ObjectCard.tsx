import { ActionIcon, Group, Text, Tooltip } from '@mantine/core';
import {
  IconBuilding,
  IconDoor,
  IconTruck,
  IconUser,
  IconWifi,
  IconX,
  type Icon,
} from '@tabler/icons-react';
import panelClasses from '../layout/dispatcher.module.css';
import { useSceneStore } from '../store/scene';
import { useSourceVersion } from '../store/source';
import { type ObjectKind, useUiStore } from '../store/ui';
import { BuildingCard } from './cards/BuildingCard';
import { PersonCard } from './cards/PersonCard';
import { RoomCard } from './cards/RoomCard';
import { SensorCard } from './cards/SensorCard';
import { VehicleCard } from './cards/VehicleCard';
import classes from './objectCard.module.css';

const ICONS: Record<ObjectKind, Icon> = {
  building: IconBuilding,
  room: IconDoor,
  vehicle: IconTruck,
  sensor: IconWifi,
  person: IconUser,
};

function useTitle(kind: ObjectKind, id: number): string {
  return useSceneStore((s) => {
    switch (kind) {
      case 'building': {
        const b = s.buildingsById.get(id);
        return b ? `${b.code} · ${b.name}` : '';
      }
      case 'room':
        return s.roomsById.get(id)?.name ?? '';
      case 'vehicle':
        return s.vehiclesById.get(id)?.code ?? '';
      case 'sensor':
        return s.sensorsById.get(id)?.name ?? '';
      case 'person':
        return s.employeesById.get(id)?.full_name ?? '';
    }
  });
}

/** Floating card with live details of the selected object. */
export function ObjectCard() {
  const selected = useUiStore((s) => s.selected);
  const { source } = useSourceVersion(1000);
  const title = useTitle(selected?.kind ?? 'building', selected?.id ?? -1);
  if (!selected) return null;
  const KindIcon = ICONS[selected.kind];
  const { kind, id } = selected;

  return (
    <div className={`${panelClasses.panel} ${classes.card}`} data-testid="object-card">
      <Group justify="space-between" wrap="nowrap" className={classes.header}>
        <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
          <KindIcon size={18} style={{ flex: 'none' }} />
          <Text fw={600} truncate>
            {title}
          </Text>
        </Group>
        <Tooltip label="Закрыть">
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            onClick={() => useUiStore.getState().clearSelection()}
          >
            <IconX size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
      <div className={classes.body}>
        {kind === 'vehicle' && <VehicleCard id={id} source={source} />}
        {kind === 'sensor' && <SensorCard id={id} source={source} />}
        {kind === 'building' && <BuildingCard id={id} source={source} />}
        {kind === 'room' && <RoomCard id={id} source={source} />}
        {kind === 'person' && <PersonCard id={id} source={source} />}
      </div>
    </div>
  );
}
