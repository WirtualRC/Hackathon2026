import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { clamp01, rng } from '../random';
import { clock, intro } from '../state';
import { unitBox } from './geometry';
import { CONTAINER, rail } from './layout';
import { mat, paint } from './materials';

const CARS = 10;
const CAR_PITCH = 15;
const LOCO = 19;
const SPEED = 7;
const dummy = new THREE.Object3D();

function trainHead(t: number): number {
  const span = rail.x1 - rail.x0 + LOCO + CARS * CAR_PITCH + 60;
  return rail.x0 - 30 + ((t * SPEED) % span);
}

function Train() {
  const loco = useRef<THREE.Group>(null);
  const cars = useRef<THREE.InstancedMesh>(null);
  const boxes = useRef<THREE.InstancedMesh>(null);
  const colors = useMemo(() => {
    const r = rng(31);
    const list = [paint.cobalt, paint.marking, paint.white, paint.alert, paint.cobalt, paint.ink];
    return Array.from({ length: CARS }, () => list[Math.floor(r() * list.length)]);
  }, []);

  useLayoutEffect(() => {
    const m = boxes.current;
    if (!m) return;
    colors.forEach((c, i) => m.setColorAt(i, c));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [colors]);

  useFrame(() => {
    const on = clamp01(intro.life * 2) > 0;
    const head = trainHead(clock.t + 40);
    const inside = (x: number, half: number) => on && x - half > rail.x0 && x + half < rail.x1;
    if (loco.current) {
      loco.current.position.x = head;
      loco.current.visible = inside(head, LOCO / 2);
    }
    for (let i = 0; i < CARS; i++) {
      const x = head - LOCO / 2 - CAR_PITCH / 2 - 1 - i * CAR_PITCH;
      const k = inside(x, CAR_PITCH / 2) ? 1 : 0;
      dummy.position.set(x, 1, rail.z);
      dummy.scale.set(14 * k, 1.1 * k, 2.8 * k);
      dummy.updateMatrix();
      cars.current?.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, 2.1, rail.z);
      dummy.scale.set(CONTAINER.l * k, CONTAINER.h * k, CONTAINER.w * k);
      dummy.updateMatrix();
      boxes.current?.setMatrixAt(i, dummy.matrix);
    }
    if (cars.current) cars.current.instanceMatrix.needsUpdate = true;
    if (boxes.current) boxes.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <group ref={loco} position={[0, 0, rail.z]} visible={false}>
        <mesh
          geometry={unitBox}
          material={mat.cobalt}
          position={[0, 1, 0]}
          scale={[LOCO, 3.6, 3]}
          castShadow
        />
        <mesh
          geometry={unitBox}
          material={mat.marking}
          position={[0, 1, 0]}
          scale={[LOCO + 0.1, 0.7, 3.05]}
        />
        <mesh
          geometry={unitBox}
          material={mat.dark}
          position={[LOCO / 2 - 2.5, 4.6, 0]}
          scale={[4, 0.5, 2.6]}
        />
      </group>
      <instancedMesh ref={cars} args={[unitBox, mat.dark, CARS]} castShadow frustumCulled={false} />
      <instancedMesh
        ref={boxes}
        args={[unitBox, mat.tinted, CARS]}
        castShadow
        frustumCulled={false}
      />
    </>
  );
}

/** Two rails with sleepers along the north edge, and a container train. */
export function Rail() {
  const group = useRef<THREE.Group>(null);
  const sleepers = useRef<THREE.InstancedMesh>(null);
  const count = Math.floor((rail.x1 - rail.x0) / 1.8);

  useLayoutEffect(() => {
    const m = sleepers.current;
    if (!m) return;
    for (let i = 0; i < count; i++) {
      dummy.position.set(rail.x0 + 0.9 + i * 1.8, 0, rail.z);
      dummy.scale.set(0.5, 0.25, 3.4);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  }, [count]);

  useFrame(() => {
    if (group.current) group.current.visible = intro.plan > 0.55;
  });

  const len = rail.x1 - rail.x0;
  const mid = (rail.x0 + rail.x1) / 2;
  return (
    <>
      <group ref={group} visible={false}>
        <instancedMesh ref={sleepers} args={[unitBox, mat.rib, count]} receiveShadow />
        {[-0.75, 0.75].map((dz) => (
          <mesh
            key={dz}
            geometry={unitBox}
            material={mat.rail}
            position={[mid, 0.25, rail.z + dz]}
            scale={[len, 0.3, 0.25]}
          />
        ))}
      </group>
      <Train />
    </>
  );
}
