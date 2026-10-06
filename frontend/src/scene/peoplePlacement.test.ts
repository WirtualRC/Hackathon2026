import { describe, expect, it } from 'vitest';
import type { Point } from '../api/sceneTypes';
import { distanceToEdges, pointInPolygon } from '../lib/polygon';
import { pointInRoom } from './peoplePlacement';

const rect: Point[] = [
  [10, 10],
  [16, 10],
  [16, 14],
  [10, 14],
];

// L-shaped room: bbox sampling hits the notch often.
const ell: Point[] = [
  [0, 0],
  [20, 0],
  [20, 4],
  [4, 4],
  [4, 20],
  [0, 20],
];

describe('pointInRoom', () => {
  it.each([
    ['rectangle', rect],
    ['L-shape', ell],
  ])('always lands inside the %s with a margin', (_, poly) => {
    for (let emp = 1; emp <= 300; emp++) {
      const [x, y] = pointInRoom(emp, 7, poly as Point[], 0.5);
      expect(pointInPolygon(x, y, poly as Point[])).toBe(true);
      expect(distanceToEdges(x, y, poly as Point[])).toBeGreaterThanOrEqual(0.5 - 1e-9);
    }
  });

  it('is deterministic and differs between people', () => {
    expect(pointInRoom(5, 3, rect)).toEqual(pointInRoom(5, 3, rect));
    expect(pointInRoom(5, 3, rect)).not.toEqual(pointInRoom(6, 3, rect));
  });
});
