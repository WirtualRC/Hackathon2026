import { describe, expect, it } from 'vitest';
import type { VehicleState } from '../api/wsTypes';
import type { VehicleSample } from '../store/liveState';
import { angleDelta, createPose, samplePose } from './interpolation';

const s = (
  ts: number,
  x: number,
  y: number,
  heading = 0,
  over: Partial<VehicleState> = {},
): VehicleSample => ({
  ts,
  state: { id: 1, x, y, floor: 0, heading, speed: 10, energy_level: 50, status: 'moving', ...over },
});

describe('angleDelta', () => {
  it('takes the shortest arc across ±π', () => {
    expect(angleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6);
    expect(angleDelta(-3, 3)).toBeCloseTo(6 - 2 * Math.PI);
    expect(angleDelta(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2);
  });
});

describe('samplePose', () => {
  it('returns false without data', () => {
    expect(samplePose(undefined, 0, createPose())).toBe(false);
    expect(samplePose([], 0, createPose())).toBe(false);
  });

  it('interpolates the middle of a segment', () => {
    const p = createPose();
    samplePose([s(1000, 0, 0), s(2000, 10, 20)], 1500, p);
    expect(p.x).toBeCloseTo(5);
    expect(p.y).toBeCloseTo(10);
  });

  it('picks the right pair in a longer buffer', () => {
    const p = createPose();
    samplePose([s(1000, 0, 0), s(2000, 10, 0), s(3000, 30, 0), s(4000, 60, 0)], 2500, p);
    expect(p.x).toBeCloseTo(20);
  });

  it('turns through ±π the short way', () => {
    const p = createPose();
    samplePose([s(0, 0, 0, Math.PI - 0.1), s(1000, 0, 0, -Math.PI + 0.1)], 500, p);
    expect(Math.abs(Math.abs(p.heading) - Math.PI)).toBeLessThan(1e-9);
  });

  it('holds the first sample before the buffer starts', () => {
    const p = createPose();
    samplePose([s(1000, 5, 5), s(2000, 10, 10)], 0, p);
    expect([p.x, p.y]).toEqual([5, 5]);
  });

  it('extrapolates at most maxExtrapolation, then holds', () => {
    const p = createPose();
    const buf = [s(1000, 0, 0), s(2000, 10, 0)];
    samplePose(buf, 2300, p, 500);
    expect(p.x).toBeCloseTo(13);
    samplePose(buf, 9000, p, 500);
    expect(p.x).toBeCloseTo(15);
  });

  it('does not extrapolate a stopped vehicle', () => {
    const p = createPose();
    samplePose([s(1000, 0, 0), s(2000, 10, 0, 0, { status: 'loading' })], 2400, p);
    expect(p.x).toBe(10);
  });

  it('snaps on teleports instead of sliding across the map', () => {
    const p = createPose();
    samplePose([s(1000, 0, 0), s(2000, 500, 0)], 1400, p);
    expect(p.x).toBe(0);
    samplePose([s(1000, 0, 0), s(2000, 500, 0)], 1600, p);
    expect(p.x).toBe(500);
  });
});
