import { BoxGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Point } from '../api/sceneTypes';

export interface WallSegment {
  a: Point;
  b: Point;
}

const KEY_PRECISION = 100; // 1 cm
const EPS = 1e-6;

const round = (v: number) => Math.round(v * KEY_PRECISION) / KEY_PRECISION;

/**
 * All room edges as a set of non-overlapping wall segments. Edges are grouped by the
 * line they lie on (direction + offset, rounded); collinear overlapping or touching
 * pieces are merged, so shared walls of neighbouring rooms appear exactly once
 * (no z-fighting) even when they only partially coincide (corridor vs. rooms).
 */
export function wallSegments(polygons: readonly (readonly Point[])[]): WallSegment[] {
  const lines = new Map<
    string,
    { ux: number; uy: number; nx: number; ny: number; c: number; spans: [number, number][] }
  >();

  for (const poly of polygons) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % poly.length];
      let dx = bx - ax;
      let dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len < EPS) continue;
      dx /= len;
      dy /= len;
      // Canonical direction: angle in [0, π).
      if (dy < -EPS || (Math.abs(dy) <= EPS && dx < 0)) {
        dx = -dx;
        dy = -dy;
      }
      const nx = -dy;
      const ny = dx;
      const c = ax * nx + ay * ny; // signed offset of the line
      const key = `${round(dx)},${round(dy)},${round(c)}`;
      let line = lines.get(key);
      if (!line) {
        line = { ux: dx, uy: dy, nx, ny, c, spans: [] };
        lines.set(key, line);
      }
      const ta = ax * dx + ay * dy;
      const tb = bx * dx + by * dy;
      line.spans.push([Math.min(ta, tb), Math.max(ta, tb)]);
    }
  }

  const out: WallSegment[] = [];
  for (const line of lines.values()) {
    line.spans.sort((p, q) => p[0] - q[0]);
    let [s0, s1] = line.spans[0];
    const emit = (t0: number, t1: number) => {
      const px = line.nx * line.c;
      const py = line.ny * line.c;
      out.push({
        a: [px + line.ux * t0, py + line.uy * t0],
        b: [px + line.ux * t1, py + line.uy * t1],
      });
    };
    for (let i = 1; i < line.spans.length; i++) {
      const [t0, t1] = line.spans[i];
      if (t0 <= s1 + 1 / KEY_PRECISION) {
        s1 = Math.max(s1, t1);
      } else {
        emit(s0, s1);
        [s0, s1] = [t0, t1];
      }
    }
    emit(s0, s1);
  }
  return out;
}

/** One merged geometry of wall boxes (thickness × height) standing on y = baseY. */
export function wallGeometry(
  segments: readonly WallSegment[],
  height: number,
  thickness: number,
  baseY = 0,
): BufferGeometry | null {
  const parts: BufferGeometry[] = [];
  for (const { a, b } of segments) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Extend by half the thickness so corners close.
    const box = new BoxGeometry(len + thickness, height, thickness);
    box.rotateY(Math.atan2(b[1] - a[1], b[0] - a[0]));
    box.translate((a[0] + b[0]) / 2, baseY + height / 2, -(a[1] + b[1]) / 2);
    parts.push(box);
  }
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}
