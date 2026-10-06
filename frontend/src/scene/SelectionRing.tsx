import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { Mesh, MeshBasicMaterial } from 'three';
import { useSceneStore } from '../store/scene';
import { useUiStore } from '../store/ui';
import { SELECTION_COLOR } from './Building';
import { floorElevation, toVec3 } from './coords';
import { vehiclePoseNow } from './objectFocus';

const RADIUS: Record<string, number> = {
  truck: 8,
  forklift: 3,
  electrocar: 3.5,
  car: 4.5,
  sensor: 2.5,
};

/** Pulsing ground ring under the selected vehicle or sensor (buildings use an outline). */
export function SelectionRing() {
  const mesh = useRef<Mesh>(null);
  const mat = useRef<MeshBasicMaterial>(null);

  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m || !mat.current) return;
    const sel = useUiStore.getState().selected;
    const scene = useSceneStore.getState();
    let radius = 0;
    if (sel?.kind === 'vehicle') {
      const p = vehiclePoseNow(sel.id);
      const v = scene.vehiclesById.get(sel.id);
      if (p && v) {
        toVec3(p.x, p.y, p.floor, undefined, m.position);
        radius = RADIUS[v.type];
      }
    } else if (sel?.kind === 'sensor') {
      const s = scene.sensorsById.get(sel.id);
      if (s) {
        const b = s.building_id !== null ? scene.buildingsById.get(s.building_id) : undefined;
        m.position.set(s.x, floorElevation(s.floor, b?.floor_height), -s.y);
        radius = RADIUS.sensor;
      }
    }
    m.visible = radius > 0;
    if (!m.visible) return;
    m.position.y += 0.12;
    const k = (Math.sin(clock.elapsedTime * 4) + 1) / 2;
    m.scale.setScalar(radius * (1 + 0.12 * k));
    mat.current.opacity = 0.55 + 0.35 * k;
  });

  return (
    <mesh ref={mesh} rotation-x={-Math.PI / 2} visible={false} renderOrder={5}>
      <ringGeometry args={[0.8, 1, 48]} />
      <meshBasicMaterial
        ref={mat}
        color={SELECTION_COLOR}
        transparent
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}
