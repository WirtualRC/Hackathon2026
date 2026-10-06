import type { TrackPoint } from '../store/liveState';

export const HEAT_CELL = 5;

export interface HeatGrid {
  cols: number;
  rows: number;
  counts: Float32Array;
  max: number;
}

/** Visits per 5 × 5 m cell from street-level track points (row 0 = south edge). */
export function accumulateHeat(
  tracks: Iterable<readonly TrackPoint[]>,
  width: number,
  height: number,
  cell = HEAT_CELL,
): HeatGrid {
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const counts = new Float32Array(cols * rows);
  let max = 0;
  for (const track of tracks) {
    for (const [, x, y, floor] of track) {
      if (floor !== 0) continue;
      const c = Math.floor(x / cell);
      const r = Math.floor(y / cell);
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      const v = ++counts[r * cols + c];
      if (v > max) max = v;
    }
  }
  return { cols, rows, counts, max };
}

/** Transparent → blue → yellow → red for t in [0, 1]; RGBA bytes. */
export function heatColor(t: number): [number, number, number, number] {
  if (t <= 0) return [0, 0, 0, 0];
  const k = Math.min(1, t);
  const stops: [number, number, number][] = [
    [30, 90, 255],
    [255, 220, 40],
    [255, 50, 30],
  ];
  const seg = k < 0.5 ? 0 : 1;
  const f = k < 0.5 ? k / 0.5 : (k - 0.5) / 0.5;
  const [a, b] = [stops[seg], stops[seg + 1]];
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
    Math.round(90 + 140 * k),
  ];
}
