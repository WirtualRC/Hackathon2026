import { Group, Text } from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import { useSceneQuery } from '../api/scene';
import { useDevUrlActions } from '../app/useDevUrlActions';
import { DispatcherLayout } from '../layout/DispatcherLayout';
import { NavMenu } from '../layout/NavMenu';
import { Scene } from '../scene/Scene';
import { ConnectionIndicator } from '../widgets/ConnectionIndicator';
import { LiveSummary } from '../widgets/LiveSummary';
import { FloorSwitcher } from '../widgets/FloorSwitcher';
import { ObjectCard } from '../widgets/ObjectCard';
import { useUiStore } from '../store/ui';

export function DispatcherPage() {
  useSceneQuery();
  useDevUrlActions();
  useHotkeys([
    [
      'Escape',
      () => {
        const ui = useUiStore.getState();
        if (ui.selected && ui.selected.kind !== 'building') ui.clearSelection();
        else if (ui.focusedBuildingId !== null) ui.exitBuilding();
        else ui.clearSelection();
      },
    ],
  ]);
  return (
    <DispatcherLayout
      scene={<Scene />}
      top={
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Text fw={700}>Диспетчерская</Text>
          <Group gap="lg" wrap="nowrap">
            <ConnectionIndicator />
            <NavMenu />
          </Group>
        </Group>
      }
      left={<LiveSummary />}
      center={
        <>
          <ObjectCard />
          <FloorSwitcher />
        </>
      }
      right={<Text c="dimmed">Инциденты</Text>}
      bottom={
        <Text c="dimmed" p="md">
          Таймлайн
        </Text>
      }
    />
  );
}
