import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { fx, intro } from '../state';
import { WAVE_RADIUS } from '../wave';
import {
  apron,
  BAY_PITCH,
  BAY_X0,
  BAYS,
  buildings,
  containerBlocks,
  parking,
  ROW_PITCH,
  ROWS_PER_BLOCK,
  roads,
  yard,
} from './layout';

type P = [number, number];

/** Flat ribbons on the ground with per-vertex "drawn so far" parameters. */
class RibbonBuilder {
  pos: number[] = [];
  t: number[] = [];
  len: number[] = [];
  delay: number[] = [];
  index: number[] = [];

  add(points: P[], closed: boolean, width: number, delay: number, y = 0.12): void {
    const pts = closed ? [...points, points[0]] : points;
    let total = 0;
    for (let i = 1; i < pts.length; i++)
      total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (total === 0) return;
    const hw = width / 2;
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const l = Math.hypot(bx - ax, bz - az);
      const dx = (bx - ax) / l;
      const dz = (bz - az) / l;
      const nx = -dz * hw;
      const nz = dx * hw;
      const sx = ax - dx * hw;
      const sz = az - dz * hw;
      const ex = bx + dx * hw;
      const ez = bz + dz * hw;
      const base = this.pos.length / 3;
      this.pos.push(
        sx + nx,
        y,
        sz + nz,
        sx - nx,
        y,
        sz - nz,
        ex + nx,
        y,
        ez + nz,
        ex - nx,
        y,
        ez - nz,
      );
      const t0 = acc / total;
      const t1 = (acc + l) / total;
      this.t.push(t0, t0, t1, t1);
      this.len.push(acc, acc, acc + l, acc + l);
      this.delay.push(delay, delay, delay, delay);
      this.index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      acc += l;
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(this.t, 1));
    g.setAttribute('aLen', new THREE.Float32BufferAttribute(this.len, 1));
    g.setAttribute('aDelay', new THREE.Float32BufferAttribute(this.delay, 1));
    g.setIndex(this.index);
    return g;
  }
}

function rect(x0: number, z0: number, x1: number, z1: number): P[] {
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
}

function circle(cx: number, cz: number, r: number, n = 36): P[] {
  return Array.from({ length: n }, (_, i): P => {
    const a = (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  });
}

/** Lines start drawing from the centre outwards, a little ahead of the rise wave. */
const delayAt = (x: number, z: number): number =>
  (Math.min(Math.hypot(x, z), WAVE_RADIUS) / WAVE_RADIUS) * 0.45;

function lineMaterial(color: string, opacity: number, dash: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uProgress: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uDash: { value: dash },
    },
    vertexShader: /* glsl */ `
      attribute float aT;
      attribute float aLen;
      attribute float aDelay;
      varying float vT;
      varying float vLen;
      varying float vDelay;
      void main() {
        vT = aT;
        vLen = aLen;
        vDelay = aDelay;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uDash;
      varying float vT;
      varying float vLen;
      varying float vDelay;
      void main() {
        float drawn = clamp((uProgress - vDelay) / 0.55, 0.0, 1.0);
        if (vT > drawn) discard;
        if (uDash > 0.0 && fract(vLen / uDash) > 0.55) discard;
        gl_FragColor = vec4(uColor, uOpacity);
      }
    `,
  });
}

const inkLines = lineMaterial('#13203b', 0.85, 0);
const thinLines = lineMaterial('#13203b', 0.55, 0);
const markingLines = lineMaterial('#ffc21a', 1, 6);

const ink = new THREE.Color('#13203b');
const inkNight = new THREE.Color('#2a6f86');

/** The general plan: footprints, road edges and yellow centre markings. */
export function PlanLines() {
  const geometries = useMemo(() => {
    const bold = new RibbonBuilder();
    const thin = new RibbonBuilder();
    const marks = new RibbonBuilder();

    for (const b of buildings) {
      const delay = delayAt(b.x, b.z);
      if (b.kind === 'silos') {
        for (const [dx, dz] of [
          [-7, -7],
          [7, -7],
          [-7, 7],
          [7, 7],
        ]) {
          bold.add(circle(b.x + dx, b.z + dz, 5.6), true, 1.4, delay);
        }
      } else if (b.kind === 'tower') {
        bold.add(circle(b.x, b.z, 5.2), true, 1.4, delay);
      } else {
        bold.add(
          rect(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2),
          true,
          1.6,
          delay,
        );
      }
    }

    for (const r of roads) {
      const [[x0, z0], [x1, z1]] = r.points;
      const hw = r.width / 2;
      const delay = delayAt((x0 + x1) / 2, (z0 + z1) / 2) * 0.6;
      if (z0 === z1) {
        thin.add(
          [
            [x0 - hw, z0 - hw],
            [x1 + hw, z0 - hw],
          ],
          false,
          0.8,
          delay,
        );
        thin.add(
          [
            [x0 - hw, z0 + hw],
            [x1 + hw, z0 + hw],
          ],
          false,
          0.8,
          delay,
        );
      } else {
        thin.add(
          [
            [x0 - hw, z0 - hw],
            [x0 - hw, z1 + hw],
          ],
          false,
          0.8,
          delay,
        );
        thin.add(
          [
            [x0 + hw, z0 - hw],
            [x0 + hw, z1 + hw],
          ],
          false,
          0.8,
          delay,
        );
      }
      if (r.marking) marks.add(r.points, false, 0.9, delay + 0.08, 0.14);
    }

    for (const a of [yard, apron, parking]) {
      thin.add(
        rect(a.x0, a.z0, a.x1, a.z1),
        true,
        0.8,
        delayAt((a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2),
      );
    }
    for (const cz of containerBlocks) {
      const half = (ROWS_PER_BLOCK * ROW_PITCH) / 2;
      for (let bay = 0; bay < BAYS; bay++) {
        const x = BAY_X0 + bay * BAY_PITCH;
        thin.add(rect(x - 6.3, cz - half, x + 6.3, cz + half), true, 0.6, delayAt(x, cz));
      }
    }
    for (let x = parking.x0 + 6; x < parking.x1 - 4; x += 5) {
      thin.add(
        [
          [x, parking.z0 + 2],
          [x, parking.z0 + 18],
        ],
        false,
        0.3,
        delayAt(x, parking.z0),
      );
      thin.add(
        [
          [x, parking.z1 - 18],
          [x, parking.z1 - 2],
        ],
        false,
        0.3,
        delayAt(x, parking.z1),
      );
    }

    return { bold: bold.build(), thin: thin.build(), marks: marks.build() };
  }, []);

  useFrame(() => {
    for (const m of [inkLines, thinLines, markingLines])
      m.uniforms.uProgress.value = intro.plan * 1.05;
    for (const m of [inkLines, thinLines]) {
      (m.uniforms.uColor.value as THREE.Color).lerpColors(ink, inkNight, fx.dispatch);
    }
  });

  return (
    <>
      <mesh geometry={geometries.thin} material={thinLines} renderOrder={1} />
      <mesh geometry={geometries.bold} material={inkLines} renderOrder={2} />
      <mesh geometry={geometries.marks} material={markingLines} renderOrder={3} />
    </>
  );
}
