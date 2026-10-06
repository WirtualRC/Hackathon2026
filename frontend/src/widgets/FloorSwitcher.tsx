import { Button, SegmentedControl, Stack, Text } from '@mantine/core';
import { IconDoorExit } from '@tabler/icons-react';
import panelClasses from '../layout/dispatcher.module.css';
import { useSceneStore } from '../store/scene';
import { useUiStore } from '../store/ui';
import classes from './floorSwitcher.module.css';

/** Vertical floor selector at the right edge of the scene, visible in building mode. */
export function FloorSwitcher() {
  const focused = useUiStore((s) => s.focusedBuildingId);
  const floor = useUiStore((s) => s.activeFloor);
  const building = useSceneStore((s) =>
    focused !== null ? s.buildingsById.get(focused) : undefined,
  );
  if (!building) return null;

  const floors = Array.from({ length: building.floors }, (_, i) => building.floors - i);
  return (
    <div className={`${panelClasses.panel} ${classes.switcher}`} data-testid="floor-switcher">
      <Stack gap={8} align="stretch">
        <Text size="xs" fw={700} ta="center">
          {building.code}
        </Text>
        <Text size="xs" c="dimmed" ta="center">
          Этаж
        </Text>
        <SegmentedControl
          orientation="vertical"
          size="sm"
          value={String(floor)}
          onChange={(v) => useUiStore.getState().setFloor(Number(v))}
          data={floors.map((f) => ({ value: String(f), label: String(f) }))}
        />
        <Button
          size="compact-xs"
          variant="light"
          color="gray"
          leftSection={<IconDoorExit size={14} />}
          onClick={() => useUiStore.getState().exitBuilding()}
        >
          Выйти
        </Button>
      </Stack>
    </div>
  );
}
