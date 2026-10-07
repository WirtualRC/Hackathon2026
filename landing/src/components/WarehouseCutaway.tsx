import { useMemo } from 'react';
import styles from './WarehouseCutaway.module.css';

/**
 * Isometric cutaway of a warehouse with its sensors, drawn as plain SVG polygons.
 * Units are metres; x runs right-down, y left-down, z up. The two front walls are cut away.
 */

const S = 9; // px per metre
const C = Math.cos(Math.PI / 6);

function project(x: number, y: number, z: number): [number, number] {
  return [(x - y) * C * S, (x + y) * 0.5 * S - z * S];
}

interface Box {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  color: string;
  /** Optional class for styling (glass etc.). */
  kind?: 'glass';
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(Math.min(255, Math.max(0, v * k)));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `rgb(${r} ${g} ${b})`;
}

const pts = (list: [number, number, number][]) =>
  list
    .map(([x, y, z]) =>
      project(x, y, z)
        .map((v) => v.toFixed(1))
        .join(','),
    )
    .join(' ');

function faces(b: Box) {
  const { x0, y0, z0, x1, y1, z1 } = b;
  return {
    top: pts([
      [x0, y0, z1],
      [x1, y0, z1],
      [x1, y1, z1],
      [x0, y1, z1],
    ]),
    right: pts([
      [x1, y0, z0],
      [x1, y1, z0],
      [x1, y1, z1],
      [x1, y0, z1],
    ]),
    front: pts([
      [x0, y1, z0],
      [x1, y1, z0],
      [x1, y1, z1],
      [x0, y1, z1],
    ]),
  };
}

const box = (
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  color: string,
  kind?: Box['kind'],
): Box => ({ x0, y0, z0, x1, y1, z1, color, kind });

const PALLETS = ['#2647f0', '#ffc21a', '#f4f6f8', '#2647f0', '#ff4a2b', '#f4f6f8', '#ffc21a'];

function buildScene(): Box[] {
  // Slab, floor and the two back walls are always behind everything else.
  const base: Box[] = [
    box(0, 0, -1.2, 62, 50, 0, '#d9dfe5'),
    box(4, 4, 0, 46, 36, 0.3, '#f6f7f8'),
    box(4, 3, 0, 46, 4, 11, '#e3e7eb'),
    box(3, 3, 0, 4, 36, 11, '#e3e7eb'),
  ];
  const out: Box[] = [
    // Energy cabinet and office on the back wall.
    box(28, 4, 0.3, 31, 5.2, 4.2, '#3b4660'),
    box(36, 4, 0.3, 46, 14, 4.5, '#9fbde6', 'glass'),
    // Cold room.
    box(36, 20, 0.3, 46, 32, 5.5, '#cfe3e6'),
  ];
  let k = 0;
  for (const y of [9, 15, 21]) {
    out.push(box(8, y, 0.3, 32, y + 3, 0.6, '#46526d'));
    for (let x = 8; x < 32; x += 4) {
      for (let lvl = 0; lvl < 3; lvl++) {
        if ((x + y + lvl) % 7 === 3) continue;
        const z = 0.6 + lvl * 2.4;
        out.push(
          box(x + 0.3, y + 0.3, z, x + 3.7, y + 2.7, z + 1.9, PALLETS[k++ % PALLETS.length]),
        );
      }
    }
    for (const x of [8, 20, 32]) out.push(box(x - 0.25, y, 0.3, x + 0.25, y + 3, 7.6, '#46526d'));
  }
  // Forklift with raised forks.
  out.push(box(24, 28, 0.3, 27, 30, 2.2, '#ffc21a'), box(27, 28.4, 0.3, 27.4, 29.6, 5, '#13203b'));
  // Dock gate frame (front-left edge) and a truck backed in.
  out.push(box(10, 35.6, 0.3, 11, 36.4, 7, '#46526d'), box(21, 35.6, 0.3, 22, 36.4, 7, '#46526d'));
  out.push(box(10, 35.6, 6, 22, 36.4, 7.2, '#46526d'));
  out.push(box(11, 37, 1, 21, 46, 5.2, '#f4f6f8'), box(11.5, 46, 0.4, 20.5, 49, 4.4, '#2647f0'));
  // Checkpoint booth and barrier.
  out.push(box(52, 30, 0, 56, 34, 3.6, '#f6f7f8'), box(49, 36, 1.4, 52, 36.4, 1.8, '#ff4a2b'));
  out.push(box(49.6, 30, 0, 50, 30.4, 4.8, '#46526d'));
  // Painter's order for the rest: far (small x + y) first, lower first.
  out.sort(
    (a, b) => a.x0 + a.x1 + a.y0 + a.y1 + a.z0 * 0.2 - (b.x0 + b.x1 + b.y0 + b.y1 + b.z0 * 0.2),
  );
  return [...base, ...out];
}

/** Sensor positions in the model, keyed by sensor type id. */
const sensorSpots: Record<string, [number, number, number][]> = {
  gps: [[25.5, 29, 6]],
  access: [[36, 9, 3.4]],
  climate: [[41, 26, 7]],
  fill: [
    [20, 16.5, 8.6],
    [14, 22.5, 8.6],
  ],
  smoke: [
    [16, 3.6, 10.2],
    [34, 3.6, 10.2],
  ],
  lpr: [[49.8, 30.2, 5.6]],
  dock: [[16, 36, 7.8]],
  energy: [[29.5, 4.6, 5]],
};

export function WarehouseCutaway({ active }: { active: string | null }) {
  const scene = useMemo(() => buildScene(), []);
  const { view, spots } = useMemo(() => {
    const all = scene.flatMap((b) => [
      project(b.x0, b.y1, b.z0),
      project(b.x1, b.y0, b.z0),
      project(b.x0, b.y0, b.z1),
      project(b.x1, b.y1, b.z0),
    ]);
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]);
    const pad = 24;
    const minX = Math.min(...xs) - pad;
    const minY = Math.min(...ys) - pad - 30;
    const w = Math.max(...xs) - minX + pad;
    const h = Math.max(...ys) - minY + pad;
    const spots = Object.entries(sensorSpots).flatMap(([id, list]) =>
      list.map(([x, y, z], i) => {
        const [sx, sy] = project(x, y, z);
        return { id, key: `${id}-${i}`, x: sx, y: sy };
      }),
    );
    return { view: { minX, minY, w, h }, spots };
  }, [scene]);

  return (
    <div className={styles.wrap}>
      <svg
        className={styles.svg}
        viewBox={`${view.minX.toFixed(1)} ${view.minY.toFixed(1)} ${view.w.toFixed(1)} ${view.h.toFixed(1)}`}
        role="img"
        aria-label="Разрез склада с датчиками"
      >
        {scene.map((b, i) => {
          const f = faces(b);
          return (
            <g key={i} className={b.kind === 'glass' ? styles.glass : undefined}>
              <polygon points={f.front} fill={shade(b.color, 0.78)} />
              <polygon points={f.right} fill={shade(b.color, 0.88)} />
              <polygon points={f.top} fill={b.color} />
            </g>
          );
        })}
        {spots.map((s) => (
          <g key={s.key} className={styles.spot} data-active={s.id === active || undefined}>
            <circle cx={s.x} cy={s.y} r={14} className={styles.halo} />
            <circle cx={s.x} cy={s.y} r={6.5} className={styles.dot} />
          </g>
        ))}
      </svg>
    </div>
  );
}
