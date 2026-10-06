import { Text } from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import { useSceneQuery } from '../api/scene';
import { useDevUrlActions } from '../app/useDevUrlActions';
import { DispatcherLayout } from '../layout/DispatcherLayout';
import { Scene } from '../scene/Scene';
import { useUiStore } from '../store/ui';
import { BottomBar } from '../widgets/BottomBar';
import { FloorSwitcher } from '../widgets/FloorSwitcher';
import { KpiPanel } from '../widgets/KpiPanel';
import { ObjectCard } from '../widgets/ObjectCard';
import { OpenIncidentsPreview } from '../widgets/OpenIncidentsPreview';
import { TopBar } from '../widgets/TopBar';

function onEscape() {
  const ui = useUiStore.getState();
  if (ui.selected && ui.selected.kind !== 'building') ui.clearSelection();
  else if (ui.focusedBuildingId !== null) ui.exitBuilding();
  else ui.clearSelection();
}

export function DispatcherPage() {
  useSceneQuery();
  useDevUrlActions();
  useHotkeys([['Escape', onEscape]]);
  return (
    <DispatcherLayout
      scene={<Scene />}
      top={<TopBar />}
      left={<KpiPanel />}
      center={
        <>
          <ObjectCard />
          <FloorSwitcher />
        </>
      }
      right={<OpenIncidentsPreview />}
      bottom={
        <BottomBar
          timeline={
            <Text c="dimmed" size="sm">
              Таймлайн
            </Text>
          }
        />
      }
    />
  );
}
