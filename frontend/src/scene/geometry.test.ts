import { type BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Point } from '../api/sceneTypes';
import { toVec3 } from './coords';
import { extrudePolygon, flatPolygon } from './geometry';

const square: Point[] = [
  [10, 20],
  [30, 20],
  [30, 50],
  [10, 50],
];

function vertices(g: BufferGeometry): Vector3[] {
  const pos = g.getAttribute('position');
  return Array.from(
    { length: pos.count },
    (_, i) => new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)),
  );
}

describe('geometry', () => {
  it('extruded base vertex matches coords.toVec3', () => {
    const vs = vertices(extrudePolygon(square, 12));
    const expected = toVec3(30, 50, 0);
    expect(vs.some((v) => v.distanceTo(expected) < 1e-6)).toBe(true);
  });

  it('extrudes upwards by height', () => {
    const vs = vertices(extrudePolygon(square, 12));
    const ys = vs.map((v) => v.y);
    expect(Math.min(...ys)).toBeCloseTo(0);
    expect(Math.max(...ys)).toBeCloseTo(12);
    expect(vs.some((v) => v.distanceTo(new Vector3(10, 12, -20)) < 1e-6)).toBe(true);
  });

  it('flat polygon lies on the ground with domain y mapped to -z', () => {
    const vs = vertices(flatPolygon(square));
    for (const v of vs) {
      expect(v.y).toBeCloseTo(0);
      expect(-v.z).toBeGreaterThanOrEqual(20 - 1e-6);
      expect(-v.z).toBeLessThanOrEqual(50 + 1e-6);
    }
  });
});
