import { useHotkeys } from '@mantine/hooks';
import { useSceneQuery } from '../api/scene';
import { useDevUrlActions } from '../app/useDevUrlActions';
import { DispatcherLayout } from '../layout/DispatcherLayout';
import { Scene } from '../scene/Scene';
import { useUiStore } from '../store/ui';
import { BottomBar } from '../widgets/BottomBar';
import { DemoPanel } from '../widgets/DemoPanel';
import { FloorSwitcher } from '../widgets/FloorSwitcher';
import { IncidentFeed } from '../widgets/IncidentFeed';
import { KpiPanel } from '../widgets/KpiPanel';
import { LayerToggles } from '../widgets/LayerToggles';
import { ObjectCard } from '../widgets/ObjectCard';
import { Timeline } from '../widgets/Timeline';
import { TopBar } from '../widgets/TopBar';
import { TourCaption } from '../widgets/TourCaption';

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
          <TourCaption />
          <LayerToggles />
          <DemoPanel />
        </>
      }
      right={<IncidentFeed />}
      bottom={<BottomBar timeline={<Timeline />} />}
    />
  );
}
