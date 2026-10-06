import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useRef } from 'react';
import { Color, type InstancedMesh, Object3D } from 'three';
import { floorKey, useSceneStore } from '../store/scene';
import { getSource } from '../store/source';
import { useUiStore } from '../store/ui';
import { DEFAULT_PERSON_COLOR, departmentColors } from '../theme';
import { floorElevation } from './coords';
import { CLICK_TOLERANCE_PX, setPointer } from './cursor';
import { pointInRoom } from './peoplePlacement';

const MAX_PEOPLE = 512;
const WALK_MS = 2000;
const BODY_CENTER = 1.2;

interface Walker {
  key: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  t0: number;
  /** Frame in which the person was last drawn. */
  frame: number;
}

const DUMMY = new Object3D();
const COLOR = new Color();
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/**
 * People of the focused building's active floor as one InstancedMesh. Each person stands
 * at a stable spot of their room and walks ~2 s to the new spot when the room changes.
 * Not drawn in the overview (buildings show a people badge instead).
 */
export function People() {
  const mesh = useRef<InstancedMesh>(null);
  const walkers = useRef(new Map<number, Walker>());
  /** instanceId -> employee id for hover and click. */
  const order = useRef<number[]>([]);
  const frame = useRef(0);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const ui = useUiStore.getState();
    const scene = useSceneStore.getState();
    const b =
      ui.focusedBuildingId !== null ? scene.buildingsById.get(ui.focusedBuildingId) : undefined;
    if (!b) {
      m.visible = false;
      return;
    }
    const f = ++frame.current;
    const rooms = scene.roomsByBuildingFloor.get(floorKey(b.id, ui.activeFloor)) ?? [];
    const presence = getSource().presence();
    const y = floorElevation(ui.activeFloor, b.floor_height) + BODY_CENTER;
    const now = performance.now();
    let i = 0;

    for (const room of rooms) {
      const ids = presence.get(String(room.id));
      if (!ids) continue;
      const key = String(room.id);
      for (const id of ids) {
        if (i >= MAX_PEOPLE) break;
        let w = walkers.current.get(id);
        if (!w || w.key !== key) {
          const [tx, ty] = pointInRoom(id, room.id, room.polygon);
          const wasVisible = w !== undefined && w.frame === f - 1;
          let fx = tx;
          let fy = ty;
          if (w && wasVisible) {
            const k = ease(Math.min(1, (now - w.t0) / WALK_MS));
            fx = w.fromX + (w.toX - w.fromX) * k;
            fy = w.fromY + (w.toY - w.fromY) * k;
          }
          w = {
            key,
            fromX: fx,
            fromY: fy,
            toX: tx,
            toY: ty,
            t0: wasVisible ? now : now - WALK_MS,
            frame: f,
          };
          walkers.current.set(id, w);
        }
        w.frame = f;
        const k = ease(Math.min(1, (now - w.t0) / WALK_MS));
        DUMMY.position.set(w.fromX + (w.toX - w.fromX) * k, y, -(w.fromY + (w.toY - w.fromY) * k));
        DUMMY.updateMatrix();
        m.setMatrixAt(i, DUMMY.matrix);
        const dept = scene.employeesById.get(id)?.department ?? '';
        m.setColorAt(i, COLOR.set(departmentColors[dept] ?? DEFAULT_PERSON_COLOR));
        order.current[i] = id;
        i++;
      }
    }
    m.count = i;
    m.visible = i > 0;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    // Instances move: let raycasting recompute bounds lazily.
    m.boundingSphere = null;
  });

  const personAt = (e: ThreeEvent<PointerEvent | MouseEvent>) =>
    e.instanceId !== undefined ? order.current[e.instanceId] : undefined;

  return (
    <instancedMesh
      ref={mesh}
      args={[undefined, undefined, MAX_PEOPLE]}
      castShadow
      frustumCulled={false}
      visible={false}
      onPointerMove={(e) => {
        const id = personAt(e);
        if (id === undefined) return;
        e.stopPropagation();
        useUiStore.getState().setHovered({ kind: 'person', id });
        setPointer(true);
      }}
      onPointerOut={() => {
        const h = useUiStore.getState().hovered;
        if (h?.kind === 'person') useUiStore.getState().clearHovered(h);
        setPointer(false);
      }}
      onClick={(e) => {
        const id = personAt(e);
        if (id === undefined || e.delta > CLICK_TOLERANCE_PX) return;
        e.stopPropagation();
        useUiStore.getState().select({ kind: 'person', id });
      }}
    >
      {/* Deliberately oversized (~2.4 m) so people read on a big screen. */}
      <capsuleGeometry args={[0.5, 1.4, 4, 10]} />
      <meshStandardMaterial roughness={0.5} emissive="#ffffff" emissiveIntensity={0.18} />
    </instancedMesh>
  );
}
