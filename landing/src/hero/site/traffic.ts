import * as THREE from 'three';
import { rng } from '../random';
import { buildings, dockX, DOCKS, parking } from './layout';

/** Closed polyline with rounded corners, parameterised by arc length. */
export function roundedLoop(
  pts: [number, number][],
  radius: number,
  y = 0,
): THREE.CurvePath<THREE.Vector3> {
  const n = pts.length;
  const v = pts.map(([x, z]) => new THREE.Vector3(x, y, z));
  const entries: THREE.Vector3[] = [];
  const exits: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const prev = v[(i - 1 + n) % n];
    const cur = v[i];
    const next = v[(i + 1) % n];
    const lin = cur.clone().sub(prev);
    const lout = next.clone().sub(cur);
    const r = Math.min(radius, lin.length() / 2, lout.length() / 2);
    entries.push(cur.clone().sub(lin.normalize().multiplyScalar(r)));
    exits.push(cur.clone().add(lout.normalize().multiplyScalar(r)));
  }
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 0; i < n; i++) {
    path.add(new THREE.QuadraticBezierCurve3(entries[i], v[i], exits[i]));
    path.add(new THREE.LineCurve3(exits[i], entries[(i + 1) % n]));
  }
  return path;
}

/**
 * Driving loops, already offset to the right-hand lane of each road.
 * 0: inner ring clockwise, 1: outer ring anticlockwise,
 * 2: in through the checkpoint, round the container yard and out, 3: yard lanes.
 */
export const loops = [
  roundedLoop(
    [
      [-152.5, -19.5],
      [202.5, -19.5],
      [202.5, 69.5],
      [-152.5, 69.5],
    ],
    7,
  ),
  roundedLoop(
    [
      [-157.5, -24.5],
      [-157.5, 74.5],
      [207.5, 74.5],
      [207.5, -24.5],
    ],
    9,
  ),
  roundedLoop(
    [
      [26.5, 290],
      [26.5, -19.5],
      [42.5, -19.5],
      [42.5, -124.5],
      [202.5, -124.5],
      [202.5, -24.5],
      [21.5, -24.5],
      [21.5, 290],
    ],
    5,
  ),
  roundedLoop(
    [
      [54, -97],
      [196, -97],
      [196, -71],
      [54, -71],
    ],
    6,
  ),
];

export const loopLengths = loops.map((l) => l.getLength());

export type VehicleKind = 'truck' | 'car' | 'electro' | 'stacker';

export interface MovingVehicle {
  kind: VehicleKind;
  loop: number;
  /** m/s */
  speed: number;
  /** Start position along the loop, 0..1. */
  offset: number;
  paint: 'cobalt' | 'marking' | 'white' | 'ink';
}

export const movingVehicles: MovingVehicle[] = [
  { kind: 'truck', loop: 2, speed: 8, offset: 0.02, paint: 'cobalt' },
  { kind: 'truck', loop: 2, speed: 8, offset: 0.27, paint: 'marking' },
  { kind: 'truck', loop: 2, speed: 8, offset: 0.52, paint: 'cobalt' },
  { kind: 'truck', loop: 2, speed: 8, offset: 0.77, paint: 'white' },
  { kind: 'truck', loop: 0, speed: 9, offset: 0.0, paint: 'marking' },
  { kind: 'truck', loop: 0, speed: 9, offset: 0.33, paint: 'cobalt' },
  { kind: 'truck', loop: 0, speed: 9, offset: 0.66, paint: 'ink' },
  { kind: 'truck', loop: 1, speed: 9, offset: 0.15, paint: 'cobalt' },
  { kind: 'truck', loop: 1, speed: 9, offset: 0.6, paint: 'marking' },
  { kind: 'car', loop: 0, speed: 12, offset: 0.5, paint: 'white' },
  { kind: 'car', loop: 1, speed: 12, offset: 0.4, paint: 'cobalt' },
  { kind: 'car', loop: 1, speed: 12, offset: 0.85, paint: 'ink' },
  { kind: 'electro', loop: 0, speed: 6, offset: 0.18, paint: 'marking' },
  { kind: 'electro', loop: 1, speed: 6, offset: 0.3, paint: 'marking' },
  { kind: 'stacker', loop: 3, speed: 4, offset: 0.1, paint: 'marking' },
  { kind: 'stacker', loop: 3, speed: 4, offset: 0.45, paint: 'marking' },
  { kind: 'stacker', loop: 3, speed: 4, offset: 0.78, paint: 'marking' },
];

const tmpTangent = new THREE.Vector3();

/** Position and heading (radians, 0 = +x, anticlockwise seen from above) at time `t`. */
export function vehiclePose(v: MovingVehicle, t: number, out: THREE.Vector3): number {
  const len = loopLengths[v.loop];
  const s = (((v.offset * len + v.speed * t) % len) + len) % len;
  const u = s / len;
  loops[v.loop].getPointAt(u, out);
  loops[v.loop].getTangentAt(u, tmpTangent);
  return Math.atan2(-tmpTangent.z, tmpTangent.x);
}

export interface ParkedVehicle {
  kind: VehicleKind;
  x: number;
  z: number;
  heading: number;
  paint: MovingVehicle['paint'];
}

/** Trucks backed into the docks and standing in the lot, cars by the office. */
export function parkedVehicles(seed = 11): ParkedVehicle[] {
  const rand = rng(seed);
  const paints: MovingVehicle['paint'][] = ['cobalt', 'marking', 'white', 'cobalt', 'ink'];
  const pick = () => paints[Math.floor(rand() * paints.length)];
  const out: ParkedVehicle[] = [];
  const dockFace = buildings[0].z + buildings[0].d / 2;
  for (let i = 0; i < DOCKS; i++) {
    if (rand() < 0.3) continue;
    out.push({
      kind: 'truck',
      x: dockX(i),
      z: dockFace + 9.2,
      heading: -Math.PI / 2,
      paint: pick(),
    });
  }
  for (let x = parking.x0 + 8.5; x < parking.x1 - 4; x += 5) {
    if (rand() < 0.55)
      out.push({ kind: 'truck', x, z: parking.z0 + 10, heading: -Math.PI / 2, paint: pick() });
    if (rand() < 0.45)
      out.push({ kind: 'truck', x, z: parking.z1 - 10, heading: Math.PI / 2, paint: pick() });
  }
  for (let x = 146; x < 196; x += 3.2) {
    if (rand() < 0.7) out.push({ kind: 'car', x, z: 50, heading: Math.PI / 2, paint: pick() });
    if (rand() < 0.6) out.push({ kind: 'car', x, z: 59, heading: -Math.PI / 2, paint: pick() });
  }
  return out;
}

/** Where the checkpoint barrier blocks the inbound lane. */
export const BARRIER_POINT = new THREE.Vector3(26.5, 0, 119);
