import { Vector3 } from 'three';
import type { BuildingDTO, Point, SensorDTO } from '../api/sceneTypes';
import type { SensorType } from '../api/wsTypes';
import { centroid } from '../lib/polygon';
import { toVec3 } from './coords';

/** Sensors shown in the overview; everything else only in building mode. */
export const OUTDOOR_SENSOR_TYPES: ReadonlySet<SensorType> = new Set(['lpr_camera', 'dock_gate']);

const OUTDOOR_HEIGHT = 5;
const INDOOR_HEIGHT = 2.4;
const WALL_OFFSET = 2.5;

/** Moves a point near a wall `d` metres outside the polygon, along the nearest edge normal. */
export function pushOutside(x: number, y: number, poly: readonly Point[], d: number): Point {
  let best = Infinity;
  let nx = 0;
  let ny = 0;
  const [cx, cy] = centroid(poly);
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j];
    const [bx, by] = poly[i];
    const ex = bx - ax;
    const ey = by - ay;
    const len = Math.hypot(ex, ey);
    if (len === 0) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (len * len)));
    const dist = Math.hypot(x - (ax + t * ex), y - (ay + t * ey));
    if (dist < best) {
      best = dist;
      // Normal of the edge, flipped to point away from the polygon centre.
      let px = ey / len;
      let py = -ex / len;
      const mx = ax + ex / 2;
      const my = ay + ey / 2;
      if ((mx - cx) * px + (my - cy) * py < 0) {
        px = -px;
        py = -py;
      }
      nx = px;
      ny = py;
    }
  }
  // From the wall point (not the sensor point) so the result is always outside.
  return [x + nx * (best + d), y + ny * (best + d)];
}

/** World position of a sensor marker in the overview or in building mode. */
export function sensorMarkerPosition(
  sensor: SensorDTO,
  building: BuildingDTO | undefined,
  interior: boolean,
  out: Vector3 = new Vector3(),
): Vector3 {
  const fh = building?.floor_height;
  if (interior || !building) {
    toVec3(sensor.x, sensor.y, sensor.floor, fh, out);
    out.y += building ? INDOOR_HEIGHT : OUTDOOR_HEIGHT;
    return out;
  }
  if (sensor.type === 'dock_gate') {
    // Just outside the wall and above roof level: visible from any side in the overview.
    const [x, y] = pushOutside(sensor.x, sensor.y, building.footprint, WALL_OFFSET);
    const roof = building.floors * building.floor_height;
    return toVec3(x, y, 0, fh, out).setY(Math.max(OUTDOOR_HEIGHT, roof + 2));
  }
  return toVec3(sensor.x, sensor.y, 0, fh, out).setY(OUTDOOR_HEIGHT);
}
