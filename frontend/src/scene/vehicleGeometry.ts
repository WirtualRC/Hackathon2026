import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleType } from '../api/wsTypes';
import { vehicleColors } from '../theme';

// Procedural low-poly vehicles. All face +X (heading 0 = east), origin at ground centre.
// Each model is merged into ONE geometry with vertex colours: one draw call per vehicle
// (plus one in the shadow pass) instead of 6–12.

type Vec3 = [number, number, number];

interface Part {
  geometry: () => BufferGeometry;
  at: Vec3;
  color: string;
}

const WHEEL_DARK = '#16191f';
const GLASS = '#1d2a3a';
const STEEL = '#495057';

const box = (lx: number, h: number, wz: number) => () => new BoxGeometry(lx, h, wz);
const wheel = (r: number, w: number, seg: number) => () =>
  new CylinderGeometry(r, r, w, seg).rotateX(Math.PI / 2);

function wheels(xs: number[], z: number, y: number, small: boolean): Part[] {
  const g = small ? wheel(0.28, 0.25, 10) : wheel(0.45, 0.35, 12);
  return xs.flatMap((x): Part[] => [
    { geometry: g, at: [x, y, z], color: WHEEL_DARK },
    { geometry: g, at: [x, y, -z], color: WHEEL_DARK },
  ]);
}

function posts(points: [number, number][], y: number, h: number): Part[] {
  return points.map(([x, z]) => ({ geometry: box(0.06, h, 0.06), at: [x, y, z], color: STEEL }));
}

const MODELS: Record<VehicleType, Part[]> = {
  truck: [
    { geometry: box(9.8, 0.4, 2.2), at: [0, 0.65, 0], color: STEEL },
    { geometry: box(2.2, 2.8, 2.5), at: [3.8, 2.25, 0], color: vehicleColors.truck },
    { geometry: box(0.1, 0.9, 2.2), at: [4.92, 2.9, 0], color: GLASS },
    { geometry: box(7.4, 3.2, 2.5), at: [-1.15, 2.45, 0], color: '#ced4da' },
    ...wheels([3.6, -2.4, -3.6], 1.1, 0.45, false),
  ],
  forklift: [
    { geometry: box(1.8, 1.1, 1.2), at: [-0.2, 0.75, 0], color: vehicleColors.forklift },
    { geometry: box(1.0, 0.08, 1.1), at: [-0.2, 2.25, 0], color: STEEL },
    ...posts(
      [
        [0.25, 0.5],
        [0.25, -0.5],
        [-0.65, 0.5],
        [-0.65, -0.5],
      ],
      1.75,
      1.0,
    ),
    { geometry: box(0.15, 2.3, 0.9), at: [0.8, 1.35, 0], color: STEEL },
    { geometry: box(1.1, 0.06, 0.12), at: [1.4, 0.2, 0.3], color: STEEL },
    { geometry: box(1.1, 0.06, 0.12), at: [1.4, 0.2, -0.3], color: STEEL },
    ...wheels([0.5, -0.8], 0.55, 0.28, true),
  ],
  electrocar: [
    { geometry: box(3.0, 0.7, 1.5), at: [0, 0.65, 0], color: vehicleColors.electrocar },
    { geometry: box(1.2, 0.3, 1.3), at: [0.1, 1.15, 0], color: STEEL },
    ...posts(
      [
        [0.8, 0.65],
        [0.8, -0.65],
        [-0.8, 0.65],
        [-0.8, -0.65],
      ],
      1.5,
      1.0,
    ),
    { geometry: box(1.8, 0.06, 1.4), at: [0, 2.0, 0], color: vehicleColors.electrocar },
    ...wheels([1.0, -1.0], 0.7, 0.28, true),
  ],
  car: [
    { geometry: box(4.5, 0.75, 1.8), at: [0, 0.7, 0], color: vehicleColors.car },
    { geometry: box(2.4, 0.6, 1.6), at: [-0.3, 1.35, 0], color: GLASS },
    ...wheels([1.4, -1.4], 0.85, 0.4, true),
  ],
};

const color = new Color();

function build(parts: Part[]): BufferGeometry {
  const pieces = parts.map(({ geometry, at, color: hex }) => {
    const g = geometry().translate(...at);
    color.set(hex);
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([color.r, color.g, color.b], i * 3);
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    return g;
  });
  const merged = mergeGeometries(pieces, false);
  for (const p of pieces) p.dispose();
  if (!merged) throw new Error('vehicle model merge failed');
  return merged;
}

const cache = new Map<VehicleType, BufferGeometry>();

/** Merged, vertex-coloured model geometry for a vehicle type (built once). */
export function vehicleGeometry(type: VehicleType): BufferGeometry {
  let g = cache.get(type);
  if (!g) {
    g = build(MODELS[type]);
    cache.set(type, g);
  }
  return g;
}
