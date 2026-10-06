import { useEffect } from 'react';
import { useLiveStore } from '../store/live';
import { openReplayAt } from '../store/replay';
import { useSceneStore } from '../store/scene';
import { type ObjectKind, useUiStore } from '../store/ui';

const KINDS = new Set<ObjectKind>(['building', 'room', 'vehicle', 'sensor', 'person']);

/**
 * Dev-only screenshot aids, applied once the scene and live data are ready:
 * `?enter=<buildingId>&floor=<n>` enters building mode, `?select=<kind>:<id>` selects
 * an object (with fly-to), `?replay=<minutes ago>` opens history, `?hour=<0-24>` forces the
 * time of day for lighting, `?tour=1` starts the camera tour, `?track=<vehicleId>` shows a track,
 * `?layers=heatmap,tracks` turns layers on, `?stats=1` shows FPS and draw calls,
 * `?fx=0` disables bloom.
 */
export function useDevUrlActions(): void {
  const loaded = useSceneStore((s) => s.loaded);
  const ready = useLiveStore((s) => s.ready);

  useEffect(() => {
    if (!import.meta.env.DEV || !loaded || !ready) return;
    const params = new URLSearchParams(location.search);
    const ui = useUiStore.getState();
    const enter = Number(params.get('enter'));
    if (enter) {
      ui.enterBuilding(enter);
      const floor = Number(params.get('floor'));
      if (floor) ui.setFloor(floor);
    }
    const hour = params.get('hour');
    if (hour !== null && Number.isFinite(Number(hour))) ui.setHourOverride(Number(hour));
    if (params.get('tour')) ui.startTour(true);
    if (params.get('stats')) ui.setShowStats(true);
    if (params.get('fx') === '0') ui.setEffectsEnabled(false);
    for (const key of (params.get('layers') ?? '').split(',').filter(Boolean)) {
      if (key in ui.layers) ui.setLayer(key as keyof typeof ui.layers, true);
    }
    const track = Number(params.get('track'));
    if (track) ui.toggleTrack(track);
    const replay = Number(params.get('replay'));
    if (replay) openReplayAt(useLiveStore.getState().clock.now() - replay * 60_000);
    const [kind, id] = (params.get('select') ?? '').split(':');
    if (KINDS.has(kind as ObjectKind) && Number(id)) {
      ui.focusObject({ kind: kind as ObjectKind, id: Number(id) });
    }
  }, [loaded, ready]);
}
