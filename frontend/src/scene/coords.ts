import { Vector3 } from 'three';

// The ONLY place where domain coordinates are converted to three.js space.
// Domain: x east, y north, metres; floor 1.. (0 = street).
// three.js: Y up, so (x, y, floor) -> (x, elevation, -y).

export const DEFAULT_FLOOR_HEIGHT = 4;

/** Elevation of a floor's slab. Street (0) and the first floor (1) are both at 0. */
export function floorElevation(floor: number, floorHeight: number = DEFAULT_FLOOR_HEIGHT): number {
  return Math.max(floor - 1, 0) * floorHeight;
}

/** Domain point -> three.js vector. Pass `out` to avoid allocations in `useFrame`. */
export function toVec3(
  x: number,
  y: number,
  floor: number = 0,
  floorHeight: number = DEFAULT_FLOOR_HEIGHT,
  out: Vector3 = new Vector3(),
): Vector3 {
  return out.set(x, floorElevation(floor, floorHeight), -y);
}

/** three.js vector -> domain plane point. */
export function toWorldXY(v: Vector3): { x: number; y: number } {
  return { x: v.x, y: -v.z };
}

/**
 * Heading (radians, 0 = east, counter-clockwise) -> `rotation.y`.
 * Rotating +X by `h` around +Y lands on (cos h, 0, -sin h), i.e. domain (cos h, sin h):
 * the mapping is the identity. All vehicle models must face +X.
 */
export function headingToRotationY(heading: number): number {
  return heading;
}
