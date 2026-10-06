import { Euler, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { floorElevation, headingToRotationY, toVec3, toWorldXY } from './coords';

describe('coords', () => {
  it('maps x east, y north to x, -z', () => {
    const v = toVec3(120, 80, 0, 4);
    expect(v.x).toBe(120);
    expect(v.y).toBe(0);
    expect(v.z).toBe(-80);
  });

  it('puts street (0) and the first floor (1) at the same height', () => {
    expect(floorElevation(0, 4)).toBe(0);
    expect(floorElevation(1, 4)).toBe(0);
    expect(toVec3(1, 2, 0, 4).y).toBe(toVec3(1, 2, 1, 4).y);
  });

  it('raises upper floors by floor height', () => {
    expect(floorElevation(3, 3.5)).toBe(7);
    expect(toVec3(0, 0, 2, 10).y).toBe(10);
  });

  it('writes into the provided vector', () => {
    const out = new Vector3();
    const res = toVec3(5, 6, 1, 4, out);
    expect(res).toBe(out);
  });

  it('toWorldXY inverts toVec3', () => {
    const p = toWorldXY(toVec3(321.5, 87.25, 2, 4));
    expect(p).toEqual({ x: 321.5, y: 87.25 });
  });

  it.each([
    [0, 1, 0],
    [Math.PI / 2, 0, 1],
    [Math.PI, -1, 0],
    [-Math.PI / 2, 0, -1],
  ])('heading %f points to domain (%f, %f)', (heading, dx, dy) => {
    const forward = new Vector3(1, 0, 0).applyEuler(new Euler(0, headingToRotationY(heading), 0));
    const dir = toWorldXY(forward);
    expect(dir.x).toBeCloseTo(dx);
    expect(dir.y).toBeCloseTo(dy);
  });
});
