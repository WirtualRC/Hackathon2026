/** Isometric mark geometry in a 48×48 box: a footprint rhombus lifted into a block. */
const W = 17.32; // half-width of the rhombus (20 · cos 30°)
const CX = 24;
const BASE_Y = 32; // centre of the footprint
const HALF_H = 10;
export const LIFT = 16;

type Pt = readonly [number, number];

function rhombus(cy: number): { top: Pt; right: Pt; bottom: Pt; left: Pt } {
  return {
    top: [CX, cy - HALF_H],
    right: [CX + W, cy],
    bottom: [CX, cy + HALF_H],
    left: [CX - W, cy],
  };
}

const str = (pts: Pt[]): string => pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');

/** Polygon point lists for the mark at `lift` ∈ [0, 1] (0 = flat plan, 1 = full block). */
export function markShapes(lift: number): {
  footprint: string;
  top: string;
  left: string;
  right: string;
  dot: Pt;
} {
  const g = rhombus(BASE_Y);
  const t = rhombus(BASE_Y - LIFT * lift);
  return {
    footprint: str([g.top, g.right, g.bottom, g.left]),
    top: str([t.top, t.right, t.bottom, t.left]),
    left: str([t.left, t.bottom, g.bottom, g.left]),
    right: str([t.bottom, t.right, g.right, g.bottom]),
    dot: [CX, BASE_Y - LIFT * lift],
  };
}

/** Perimeter of the footprint rhombus, for stroke-dash drawing. */
export const FOOTPRINT_LENGTH = 4 * Math.hypot(W, HALF_H);
