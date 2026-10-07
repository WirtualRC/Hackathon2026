import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { backOut, clamp01 } from '../random';
import { clock, fx, intro } from '../state';
import { unitSphere } from './geometry';
import { glow, mat, paint } from './materials';
import {
  BARRIER_POINT,
  movingVehicles,
  parkedVehicles,
  type VehicleKind,
  vehiclePose,
} from './traffic';

const PAINT = 1; // vertex colour of painted panels (tinted by the instance colour)
const GLASS = 0.16;
const TYRE = 0.1;

/** Box with a flat vertex colour, given by its centre and size (model faces +x). */
function part(
  cx: number,
  cy: number,
  cz: number,
  l: number,
  h: number,
  w: number,
  shade: number,
  rotZ = 0,
) {
  const g = new THREE.BoxGeometry(l, h, w);
  if (rotZ) g.rotateZ(rotZ);
  g.translate(cx, cy, cz);
  const n = g.attributes.position.count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(shade), 3));
  return g;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g ?? new THREE.BufferGeometry();
}

const geometries = {
  cab: merged([
    part(7.4, 2.05, 0, 2.6, 2.9, 2.5, PAINT),
    part(8.72, 2.75, 0, 0.08, 1.1, 2.2, GLASS),
    part(7.4, 0.55, 0, 1.1, 1.1, 2.6, TYRE),
  ]),
  trailer: merged([
    part(-1.5, 3.1, 0, 14, 3.7, 2.55, PAINT),
    part(-1.1, 0.9, 0, 15.6, 0.5, 2.1, TYRE),
    part(-6.4, 0.55, 0, 2.6, 1.1, 2.6, TYRE),
    part(4.2, 0.55, 0, 1.1, 1.1, 2.6, TYRE),
  ]),
  car: merged([
    part(0, 0.85, 0, 4.4, 1.0, 1.9, PAINT),
    part(-0.2, 1.7, 0, 2.4, 0.75, 1.72, GLASS),
    part(0, 0.35, 0, 3.4, 0.7, 2.0, TYRE),
  ]),
  electro: merged([
    part(0, 0.8, 0, 3, 1.0, 1.5, PAINT),
    part(-0.2, 2.25, 0, 2.3, 0.14, 1.55, PAINT),
    part(-0.2, 1.6, 0, 0.12, 1.2, 1.4, GLASS),
    part(0, 0.3, 0, 2.2, 0.6, 1.6, TYRE),
  ]),
  stacker: merged([
    part(0, 1.5, 0, 6.4, 2.2, 3, PAINT),
    part(-0.8, 3.3, 0, 1.8, 1.6, 1.8, GLASS),
    part(0.6, 4.6, 0, 9, 0.8, 0.9, TYRE, 0.32),
    part(4.9, 5.8, 0, 0.5, 0.6, 3.6, TYRE),
    part(0, 0.6, 0, 5.4, 1.2, 3.2, TYRE),
  ]),
};

const paintColor = (p: keyof typeof paint): THREE.Color => paint[p];

const KINDS: VehicleKind[] = ['truck', 'car', 'electro', 'stacker'];

/** Instance slots: moving vehicles first, parked after, grouped by kind. */
function useSlots() {
  return useMemo(() => {
    const parked = parkedVehicles();
    const byKind = Object.fromEntries(
      KINDS.map((k) => [k, { moving: [] as number[], parked: [] as number[] }]),
    ) as Record<VehicleKind, { moving: number[]; parked: number[] }>;
    movingVehicles.forEach((v, i) => byKind[v.kind].moving.push(i));
    parked.forEach((v, i) => byKind[v.kind].parked.push(i));
    return { parked, byKind };
  }, []);
}

const dummy = new THREE.Object3D();
const pos = new THREE.Vector3();

type MeshKey = 'cab' | 'trailer' | 'car' | 'electro' | 'stacker';
type Meshes = Record<MeshKey, THREE.InstancedMesh | null>;

/** Instanced meshes drawing one vehicle kind (a truck is a cab plus a trailer). */
function meshesFor(m: Meshes, kind: VehicleKind): (THREE.InstancedMesh | null)[] {
  return kind === 'truck' ? [m.cab, m.trailer] : [m[kind]];
}

export function Vehicles() {
  const { parked, byKind } = useSlots();
  const meshes = useRef<Meshes>({
    cab: null,
    trailer: null,
    car: null,
    electro: null,
    stacker: null,
  });
  const beacons = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    for (const kind of KINDS) {
      const { moving, parked: still } = byKind[kind];
      const [body, trailer] = meshesFor(meshes.current, kind);
      moving.forEach((vi, slot) => {
        body?.setColorAt(slot, paintColor(movingVehicles[vi].paint));
        trailer?.setColorAt(slot, slot % 3 === 1 ? paint.marking : paint.white);
      });
      still.forEach((pi, j) => {
        const slot = moving.length + j;
        body?.setColorAt(slot, paintColor(parked[pi].paint));
        trailer?.setColorAt(slot, j % 4 === 2 ? paint.cobalt : paint.white);
      });
      for (const m of [body, trailer]) if (m?.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }, [byKind, parked]);

  useFrame((_, delta) => {
    const t = clock.t - fx.rewind;
    const live = backOut(clamp01(intro.life * 2.5), 1.6);
    const still = backOut(clamp01((intro.props - 0.45) / 0.4), 1.6);
    let nearBarrier = Infinity;

    for (const kind of KINDS) {
      const { moving, parked: idle } = byKind[kind];
      const targets = meshesFor(meshes.current, kind);
      moving.forEach((vi, slot) => {
        const v = movingVehicles[vi];
        const heading = vehiclePose(v, t, pos);
        if (v.loop === 2) nearBarrier = Math.min(nearBarrier, pos.distanceTo(BARRIER_POINT));
        dummy.position.copy(pos);
        dummy.rotation.set(0, heading, 0);
        dummy.scale.setScalar(Math.max(live, 0.0001));
        dummy.updateMatrix();
        for (const m of targets) m?.setMatrixAt(slot, dummy.matrix);
        if (beacons.current) {
          dummy.position.y += kind === 'truck' ? 7.5 : 4.5;
          dummy.scale.setScalar(Math.max(fx.dispatch * live * 1.6, 0.0001));
          dummy.updateMatrix();
          beacons.current.setMatrixAt(vi, dummy.matrix);
        }
      });
      idle.forEach((pi, j) => {
        const p = parked[pi];
        dummy.position.set(p.x, 0, p.z);
        dummy.rotation.set(0, p.heading, 0);
        dummy.scale.setScalar(Math.max(still, 0.0001));
        dummy.updateMatrix();
        for (const m of targets) m?.setMatrixAt(moving.length + j, dummy.matrix);
      });
      for (const m of targets) if (m) m.instanceMatrix.needsUpdate = true;
    }
    if (beacons.current) beacons.current.instanceMatrix.needsUpdate = true;

    const open = nearBarrier < 34 ? 1 : 0;
    fx.barrier += (open - fx.barrier) * Math.min(1, delta * 3);
  });

  const count = (kind: VehicleKind) => byKind[kind].moving.length + byKind[kind].parked.length;
  const common = { castShadow: true, receiveShadow: true, frustumCulled: false };

  return (
    <>
      <instancedMesh
        ref={(m) => {
          meshes.current.cab = m;
        }}
        args={[geometries.cab, mat.vehicle, count('truck')]}
        {...common}
      />
      <instancedMesh
        ref={(m) => {
          meshes.current.trailer = m;
        }}
        args={[geometries.trailer, mat.vehicle, count('truck')]}
        {...common}
      />
      <instancedMesh
        ref={(m) => {
          meshes.current.car = m;
        }}
        args={[geometries.car, mat.vehicle, count('car')]}
        {...common}
      />
      <instancedMesh
        ref={(m) => {
          meshes.current.electro = m;
        }}
        args={[geometries.electro, mat.vehicle, count('electro')]}
        {...common}
      />
      <instancedMesh
        ref={(m) => {
          meshes.current.stacker = m;
        }}
        args={[geometries.stacker, mat.vehicle, count('stacker')]}
        {...common}
      />
      <instancedMesh
        ref={beacons}
        args={[unitSphere, glow.signal, movingVehicles.length]}
        frustumCulled={false}
      />
    </>
  );
}
