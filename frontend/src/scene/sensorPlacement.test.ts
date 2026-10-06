import { describe, expect, it } from 'vitest';
import type { Point } from '../api/sceneTypes';
import { pointInPolygon } from '../lib/polygon';
import { pushOutside } from './sensorPlacement';

const rect: Point[] = [
  [0, 0],
  [100, 0],
  [100, 50],
  [0, 50],
];

describe('pushOutside', () => {
  it('moves a point near the north wall north of the building', () => {
    const [x, y] = pushOutside(40, 49, rect, 2.5);
    expect(x).toBeCloseTo(40);
    expect(y).toBeCloseTo(52.5);
    expect(pointInPolygon(x, y, rect)).toBe(false);
  });

  it('works for the west wall', () => {
    const [x, y] = pushOutside(1, 20, rect, 2);
    expect(x).toBeCloseTo(-2);
    expect(y).toBeCloseTo(20);
  });
});
