import type { Point } from '../api/sceneTypes';
import { bbox, centroid, distanceToEdges, pointInPolygon } from '../lib/polygon';

/** Integer hash of two ids (deterministic seed for a person in a room). */
export function hashPair(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  return h >>> 0;
}

function prng(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/**
 * Stable pseudo-random spot for an employee inside a room polygon, at least `margin`
 * metres from the walls (rejection sampling over the bounding box; centroid fallback).
 */
export function pointInRoom(
  employeeId: number,
  roomId: number,
  polygon: readonly Point[],
  margin = 0.5,
): Point {
  const rnd = prng(hashPair(employeeId, roomId));
  const box = bbox(polygon);
  const w = box.maxX - box.minX - 2 * margin;
  const h = box.maxY - box.minY - 2 * margin;
  if (w > 0 && h > 0) {
    for (let i = 0; i < 40; i++) {
      const x = box.minX + margin + rnd() * w;
      const y = box.minY + margin + rnd() * h;
      if (pointInPolygon(x, y, polygon) && distanceToEdges(x, y, polygon) >= margin) return [x, y];
    }
  }
  return centroid(polygon);
}
