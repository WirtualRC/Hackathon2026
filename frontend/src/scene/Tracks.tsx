import { Line } from '@react-three/drei';
import { useMemo } from 'react';
import { Color } from 'three';
import type { VehicleType } from '../api/wsTypes';
import type { TrackPoint } from '../store/liveState';
import { useSceneStore } from '../store/scene';
import { useSourceVersion } from '../store/source';
import { useUiStore } from '../store/ui';
import { sceneColors, vehicleColors } from '../theme';
import { floorElevation } from './coords';

export const TRACK_WINDOW_MS = 10 * 60_000;
const LIFT = 0.35;
const FADED = new Color(sceneColors.background);

function TrackLine({ points, type }: { points: TrackPoint[]; type: VehicleType }) {
  const { positions, colors } = useMemo(() => {
    const head = new Color(vehicleColors[type]).multiplyScalar(1.6);
    const n = points.length;
    return {
      positions: points.map(([, x, y, floor]): [number, number, number] => [
        x,
        floorElevation(floor) + LIFT,
        -y,
      ]),
      // Old points fade into the background, the newest are bright (and bloom a little).
      colors: points.map((_, i) => FADED.clone().lerp(head, n > 1 ? i / (n - 1) : 1)),
    };
  }, [points, type]);
  return (
    <Line
      points={positions}
      vertexColors={colors}
      lineWidth={3}
      toneMapped={false}
      raycast={() => null}
    />
  );
}

/**
 * Recent paths (last 10 min): the vehicle with "Трек" on, or every vehicle when the
 * "Треки" layer is enabled. Works in LIVE and history.
 */
export function Tracks() {
  const trackId = useUiStore((s) => s.trackVehicleId);
  const all = useUiStore((s) => s.layers.tracks);
  // Subscribe to live data only while something is shown.
  return all || trackId !== null ? <TrackLines all={all} trackId={trackId} /> : null;
}

function TrackLines({ all, trackId }: { all: boolean; trackId: number | null }) {
  const vehicles = useSceneStore((s) => s.vehicles);
  const { source } = useSourceVersion(1000);
  const shown = all ? vehicles : vehicles.filter((v) => v.id === trackId);
  const since = source.now() - TRACK_WINDOW_MS;
  return (
    <>
      {shown.map((v) => {
        const points = source.vehicleTrack(v.id, since);
        return points.length < 2 ? null : <TrackLine key={v.id} points={points} type={v.type} />;
      })}
    </>
  );
}
