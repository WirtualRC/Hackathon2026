import { describe, expect, it } from 'vitest';
import type { Point } from '../api/sceneTypes';
import { wallGeometry, wallSegments, type WallSegment } from './walls';

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

const length = (s: WallSegment) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
const total = (segs: WallSegment[]) => segs.reduce((n, s) => n + length(s), 0);

/** No two segments on the same line overlap by more than a centimetre. */
function assertNoOverlap(segs: WallSegment[]) {
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const [p, q] = [segs[i], segs[j]];
      const horizontal = (s: WallSegment) => Math.abs(s.a[1] - s.b[1]) < 1e-6;
      if (horizontal(p) && horizontal(q) && Math.abs(p.a[1] - q.a[1]) < 1e-6) {
        const [p0, p1] = [Math.min(p.a[0], p.b[0]), Math.max(p.a[0], p.b[0])];
        const [q0, q1] = [Math.min(q.a[0], q.b[0]), Math.max(q.a[0], q.b[0])];
        expect(Math.min(p1, q1) - Math.max(p0, q0)).toBeLessThan(0.01);
      }
    }
  }
}

describe('wallSegments', () => {
  it('keeps a shared edge of two rooms once', () => {
    const segs = wallSegments([rect(0, 0, 10, 10), rect(10, 0, 20, 10)]);
    // Bottom and top merge into one 20 m wall each, plus x = 0, 10, 20.
    expect(segs).toHaveLength(5);
    expect(total(segs)).toBeCloseTo(20 + 20 + 10 * 3);
  });

  it('merges partial overlaps between a corridor and rooms', () => {
    const rooms = [rect(0, 0, 10, 4), rect(10, 0, 20, 4), rect(0, 4, 20, 6), rect(0, 6, 20, 10)];
    const segs = wallSegments(rooms);
    assertNoOverlap(segs);
    // Horizontal: y = 0, 4, 6, 10 (20 m each); vertical: x = 0 and 20 (10 m), x = 10 (4 m).
    expect(total(segs)).toBeCloseTo(4 * 20 + 2 * 10 + 4);
  });

  it('handles reversed winding and rotated walls', () => {
    const tri: Point[] = [
      [0, 0],
      [10, 10],
      [10, 0],
    ];
    const segs = wallSegments([tri, [...tri].reverse()]);
    expect(segs).toHaveLength(3);
  });

  it('builds one merged geometry', () => {
    const g = wallGeometry(wallSegments([rect(0, 0, 10, 10), rect(10, 0, 20, 10)]), 2.6, 0.2);
    expect(g).not.toBeNull();
    g!.computeBoundingBox();
    expect(g!.boundingBox!.max.y).toBeCloseTo(2.6);
    expect(g!.boundingBox!.min.x).toBeCloseTo(-0.1);
  });
});
