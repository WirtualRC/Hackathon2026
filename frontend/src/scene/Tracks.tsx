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

/** Recent path (last 10 min) of the vehicle with "Трек" on; works in LIVE and history. */
export function Tracks() {
  const trackId = useUiStore((s) => s.trackVehicleId);
  const vehiclesById = useSceneStore((s) => s.vehiclesById);
  const { source } = useSourceVersion(1000);
  if (trackId === null) return null;
  const v = vehiclesById.get(trackId);
  const points = source.vehicleTrack(trackId, source.now() - TRACK_WINDOW_MS);
  if (!v || points.length < 2) return null;
  return <TrackLine points={points} type={v.type} />;
}
