import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { IncidentDTO } from '../api/wsTypes';
import { useLiveStore } from '../store/live';
import { useSceneStore } from '../store/scene';
import { tourStops } from '../store/selectors';
import { getSource } from '../store/source';
import { useUiStore } from '../store/ui';
import { focusIncident } from './incidentFocus';
import { objectFocus } from './objectFocus';

const IDLE_MS = 60_000;
const ORBIT_MS = 20_000;
const VISIT_MS = 10_000;
/** Radians per second around the site centre. */
const ORBIT_SPEED = 0.06;
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'] as const;

type Phase = { kind: 'orbit' | 'visit'; until: number };

function flyToOverview() {
  const { site } = useSceneStore.getState();
  useUiStore
    .getState()
    .flyTo({ x: site.width / 2, y: site.height / 2, distance: 620, polar: 0.95 });
}

/**
 * Screensaver for the big screen: after a minute without input (overview only) or via the
 * top-bar toggle, the camera orbits the site and every 20 s visits an interesting spot for
 * 10 s. Any input stops it; a new critical incident stops it and focuses the incident.
 */
export function CameraTour() {
  // 0 until mounted: the first effect stamps the real time (no impure calls in render).
  const lastInput = useRef(0);
  const phase = useRef<Phase>({ kind: 'orbit', until: 0 });
  const wasTouring = useRef(false);
  const stopIndex = useRef(0);

  useEffect(() => {
    lastInput.current = performance.now();
    const onInput = (e: Event) => {
      lastInput.current = performance.now();
      const ui = useUiStore.getState();
      if (ui.tourManual && e.type === 'pointermove') return;
      ui.stopTour();
    };
    for (const e of INPUT_EVENTS) window.addEventListener(e, onInput, { passive: true });
    return () => {
      for (const e of INPUT_EVENTS) window.removeEventListener(e, onInput);
    };
  }, []);

  // New critical incidents interrupt the tour and, if enabled, take the camera there.
  useEffect(() => {
    const seen = new Set<number>(useLiveStore.getState().data.incidents.keys());
    return useLiveStore.subscribe((s) => {
      let fresh: IncidentDTO | undefined;
      for (const inc of s.data.incidents.values()) {
        if (seen.has(inc.id)) continue;
        seen.add(inc.id);
        if (inc.severity === 'critical') fresh = inc;
      }
      if (!fresh) return;
      const ui = useUiStore.getState();
      if (!ui.touring) return;
      ui.stopTour();
      lastInput.current = performance.now();
      if (ui.autoFocusCritical) focusIncident(fresh);
    });
  }, []);

  useFrame((_, dt) => {
    const ui = useUiStore.getState();
    const now = performance.now();
    if (!ui.touring) {
      wasTouring.current = false;
      const idle = now - lastInput.current > IDLE_MS;
      const overview = ui.focusedBuildingId === null && ui.followVehicleId === null;
      if (ui.tourEnabled && idle && overview && ui.controls) ui.startTour();
      return;
    }
    const controls = ui.controls;
    if (!controls) return;
    if (!wasTouring.current) {
      wasTouring.current = true;
      phase.current = { kind: 'orbit', until: now + ORBIT_MS };
      flyToOverview();
      ui.setTourCaption('Облёт территории');
    }

    if (phase.current.kind === 'orbit') {
      void controls.rotate(ORBIT_SPEED * dt, 0, false);
      if (now < phase.current.until) return;
      const stops = tourStops(getSource(), useSceneStore.getState());
      const stop = stops.length ? stops[stopIndex.current++ % stops.length] : undefined;
      const f = stop ? objectFocus(stop.kind, stop.id) : undefined;
      if (stop && f) {
        ui.flyTo({ ...f, distance: f.distance * 1.3 });
        if (stop.kind === 'vehicle') ui.setFollow(stop.id);
        ui.setTourCaption(stop.reason);
      }
      phase.current = { kind: 'visit', until: now + VISIT_MS };
      return;
    }

    // Visit: slow turn around the spot, then back to the orbit.
    void controls.rotate(ORBIT_SPEED * 0.6 * dt, 0, false);
    if (now < phase.current.until) return;
    ui.setFollow(null);
    flyToOverview();
    ui.setTourCaption('Облёт территории');
    phase.current = { kind: 'orbit', until: now + ORBIT_MS };
  });

  return null;
}
