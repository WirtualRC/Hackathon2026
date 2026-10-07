import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { backOut, bounceOut, clamp01, rng } from '../random';
import { clock, intro } from '../state';
import { waveStart } from '../wave';
import { unitBox } from './geometry';
import {
  BAY_PITCH,
  BAY_X0,
  BAYS,
  CONTAINER,
  containerBlocks,
  ROW_PITCH,
  ROWS_PER_BLOCK,
} from './layout';
import { mat, paint } from './materials';

interface Slot {
  x: number;
  y: number;
  z: number;
  start: number;
  color: THREE.Color;
}

function pickPaint(r: number): THREE.Color {
  if (r < 0.3) return paint.cobalt;
  if (r < 0.54) return paint.marking;
  if (r < 0.7) return paint.alert;
  if (r < 0.88) return paint.white;
  if (r < 0.95) return paint.ink;
  return paint.teal;
}

/** Stacks of 40 ft containers; the stacks drop in tier by tier during the intro. */
function buildContainerSlots(seed = 7): Slot[] {
  const rand = rng(seed);
  const out: Slot[] = [];
  for (const cz of containerBlocks) {
    const z0 = cz - (ROWS_PER_BLOCK * ROW_PITCH) / 2 + ROW_PITCH / 2;
    for (let bay = 0; bay < BAYS; bay++) {
      for (let row = 0; row < ROWS_PER_BLOCK; row++) {
        const r = rand();
        const tiers = r < 0.1 ? 0 : r < 0.3 ? 1 : r < 0.55 ? 2 : r < 0.82 ? 3 : 4;
        const x = BAY_X0 + bay * BAY_PITCH;
        const z = z0 + row * ROW_PITCH;
        for (let tier = 0; tier < tiers; tier++) {
          out.push({
            x,
            y: tier * CONTAINER.h,
            z,
            start: waveStart(x, z) * 0.35 + tier * 0.1 + rand() * 0.12,
            color: pickPaint(rand()),
          });
        }
      }
    }
  }
  return out;
}

const DROP = 0.3;
const dummy = new THREE.Object3D();

function Containers() {
  const slots = useMemo(() => buildContainerSlots(), []);
  const ref = useRef<THREE.InstancedMesh>(null);
  const last = useRef(-1);

  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    slots.forEach((s, i) => m.setColorAt(i, s.color));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [slots]);

  useFrame(() => {
    const m = ref.current;
    if (!m || intro.props === last.current) return;
    last.current = intro.props;
    slots.forEach((s, i) => {
      const t = clamp01((intro.props - s.start) / DROP);
      dummy.position.set(s.x, s.y + (1 - bounceOut(t)) * 26, s.z);
      const k = t > 0 ? 1 : 0;
      dummy.scale.set(CONTAINER.l * k, CONTAINER.h * 0.97 * k, CONTAINER.w * k);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  });

  return (
    <instancedMesh
      ref={ref}
      args={[unitBox, mat.tinted, slots.length]}
      castShadow
      receiveShadow
      frustumCulled={false}
    />
  );
}

/** Rubber-tyred gantry crane straddling a container block; drives slowly along it. */
function Crane({ cz, phase }: { cz: number; phase: number }) {
  const ref = useRef<THREE.Group>(null);
  const hoist = useRef<THREE.Group>(null);
  const span = (ROWS_PER_BLOCK * ROW_PITCH) / 2 + 2.2;
  const H = 17;
  const xMin = BAY_X0;
  const xMax = BAY_X0 + (BAYS - 1) * BAY_PITCH;

  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const grow = backOut(clamp01((intro.props - 0.15) / 0.5), 1.4);
    g.visible = grow > 0.001;
    g.scale.y = Math.max(grow, 0.001);
    const u = 0.5 + 0.5 * Math.sin(clock.t * 0.045 + phase);
    g.position.x = xMin + (xMax - xMin) * u;
    if (hoist.current)
      hoist.current.position.y = H - 5 - (0.5 + 0.5 * Math.sin(clock.t * 0.3 + phase)) * 7;
  });

  const legs: [number, number][] = [
    [-4.2, -span],
    [4.2, -span],
    [-4.2, span],
    [4.2, span],
  ];

  return (
    <group ref={ref} position={[xMin, 0, cz]}>
      {legs.map(([x, z]) => (
        <mesh
          key={`${x}:${z}`}
          geometry={unitBox}
          material={mat.marking}
          position={[x, 0, z]}
          scale={[0.9, H, 0.9]}
          castShadow
        />
      ))}
      {[-span, span].map((z) => (
        <mesh
          key={z}
          geometry={unitBox}
          material={mat.marking}
          position={[0, 0.2, z]}
          scale={[10, 1, 1.4]}
          castShadow
        />
      ))}
      {[-4.2, 4.2].map((x) => (
        <mesh
          key={x}
          geometry={unitBox}
          material={mat.marking}
          position={[x, H, 0]}
          scale={[1.3, 1.6, span * 2 + 1.4]}
          castShadow
        />
      ))}
      <mesh
        geometry={unitBox}
        material={mat.dark}
        position={[0, H + 1.6, -span + 3]}
        scale={[7, 2.4, 4]}
        castShadow
      />
      <group ref={hoist} position={[0, H - 8, 0]}>
        <mesh
          geometry={unitBox}
          material={mat.dark}
          scale={[CONTAINER.l * 0.9, 0.6, 2.2]}
          castShadow
        />
      </group>
    </group>
  );
}

export function Yard() {
  return (
    <>
      <Containers />
      <Crane cz={containerBlocks[0]} phase={0} />
      <Crane cz={containerBlocks[2]} phase={2.4} />
    </>
  );
}
