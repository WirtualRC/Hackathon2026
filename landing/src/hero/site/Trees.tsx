import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { backOut, clamp01, rng } from '../random';
import { intro } from '../state';
import { waveStart } from '../wave';
import { unitCylinder } from './geometry';
import { apron, buildings, parking, podium, rail, roads, yard } from './layout';
import { mat } from './materials';

interface Tree {
  x: number;
  z: number;
  s: number;
  start: number;
}

type Rect = [number, number, number, number];

function blocked(x: number, z: number, rects: Rect[]): boolean {
  return rects.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1);
}

/** Model trees along the edges and between buildings, kept off roads and buildings. */
function plantTrees(seed = 3): Tree[] {
  const rand = rng(seed);
  const rects: Rect[] = [
    ...buildings.map((b): Rect => [
      b.x - b.w / 2 - 4,
      b.z - b.d / 2 - 4,
      b.x + b.w / 2 + 4,
      b.z + b.d / 2 + 4,
    ]),
    ...roads.map((r): Rect => {
      const [[x0, z0], [x1, z1]] = r.points;
      const p = r.width / 2 + 3;
      return [
        Math.min(x0, x1) - p,
        Math.min(z0, z1) - p,
        Math.max(x0, x1) + p,
        Math.max(z0, z1) + p,
      ];
    }),
    ...[yard, apron, parking].map((a): Rect => [a.x0 - 3, a.z0 - 3, a.x1 + 3, a.z1 + 3]),
    [rail.x0, rail.z - 5, rail.x1, rail.z + 5],
    [140, 46, 200, 64], // office car park
  ];
  const px0 = podium.x - podium.w / 2 + 8;
  const px1 = podium.x + podium.w / 2 - 8;
  const pz0 = podium.z - podium.d / 2 + 8;
  const pz1 = podium.z + podium.d / 2 - 8;
  const strips: Rect[] = [
    [px0, pz1 - 10, px1, pz1],
    [px0, pz0, px0 + 10, pz1],
    [px1 - 10, pz0 + 20, px1, pz1],
    [px0, pz0, px1, pz0 + 6],
    [-150, 52, 130, 66],
    [186, 0, px1, 66],
    [-60, 90, 15, 140],
    [60, 90, 140, 140],
  ];
  const out: Tree[] = [];
  for (const [x0, z0, x1, z1] of strips) {
    const area = (x1 - x0) * (z1 - z0);
    const n = Math.round(area / 95);
    for (let i = 0; i < n; i++) {
      const x = x0 + rand() * (x1 - x0);
      const z = z0 + rand() * (z1 - z0);
      if (blocked(x, z, rects)) continue;
      if (out.some((t) => Math.hypot(t.x - x, t.z - z) < 6.5)) continue;
      out.push({
        x,
        z,
        s: 0.75 + rand() * 0.5,
        start: 0.25 + waveStart(x, z) * 0.6 + rand() * 0.1,
      });
    }
  }
  return out;
}

const crownGeometry = new THREE.IcosahedronGeometry(1, 1);
const dummy = new THREE.Object3D();

export function Trees() {
  const trees = useMemo(() => plantTrees(), []);
  const crowns = useRef<THREE.InstancedMesh>(null);
  const trunks = useRef<THREE.InstancedMesh>(null);
  const last = useRef(-1);

  useFrame(() => {
    if (intro.props === last.current) return;
    last.current = intro.props;
    trees.forEach((t, i) => {
      const k = backOut(clamp01((intro.props - t.start) / 0.3), 1.8) * t.s;
      dummy.position.set(t.x, 6.2 * t.s, t.z);
      dummy.scale.set(3.4 * k, 4 * k, 3.4 * k);
      dummy.updateMatrix();
      crowns.current?.setMatrixAt(i, dummy.matrix);
      dummy.position.set(t.x, 0, t.z);
      dummy.scale.set(0.5 * k, 3.2 * k, 0.5 * k);
      dummy.updateMatrix();
      trunks.current?.setMatrixAt(i, dummy.matrix);
    });
    if (crowns.current) crowns.current.instanceMatrix.needsUpdate = true;
    if (trunks.current) trunks.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh
        ref={crowns}
        args={[crownGeometry, mat.tree, trees.length]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={trunks}
        args={[unitCylinder, mat.rib, trees.length]}
        frustumCulled={false}
      />
    </>
  );
}
