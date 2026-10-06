import { Edges, Outlines } from '@react-three/drei';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  type Mesh,
} from 'three';
import type { BuildingDTO, Point } from '../api/sceneTypes';
import { centroid } from '../lib/polygon';
import { useUiStore } from '../store/ui';
import { buildingTypeColors } from '../theme';
import { CLICK_TOLERANCE_PX, hoverHandlers, selectOnClick } from './cursor';
import { environment } from './environment';
import { extrudePolygon, flatPolygon } from './geometry';
import { windowTexture } from './windowTexture';

export const SELECTION_COLOR = '#66d9ff';
const WINDOW_LIGHT = '#ffcf7a';
/** HDR red so the halo passes the bloom threshold. */
const ALARM_RED = new Color(3, 0.35, 0.3);

/** Outline of the footprint at every inter-floor height. */
function floorLines(building: BuildingDTO): BufferGeometry {
  const pts: number[] = [];
  const fp = building.footprint;
  for (let k = 1; k < building.floors; k++) {
    const y = k * building.floor_height;
    for (let i = 0; i < fp.length; i++) {
      const [ax, ay] = fp[i];
      const [bx, by] = fp[(i + 1) % fp.length];
      pts.push(ax, y, -ay, bx, y, -by);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pts, 3));
  return g;
}

/** Footprint scaled around its centroid (alarm halo on the ground). */
function scaled(points: readonly Point[], k: number, pad: number): Point[] {
  const [cx, cy] = centroid(points);
  return points.map(([x, y]) => {
    const dx = x - cx;
    const dy = y - cy;
    const len = Math.hypot(dx, dy) || 1;
    return [cx + dx * k + (dx / len) * pad, cy + dy * k + (dy / len) * pad];
  });
}

/** Whole building as one extruded block (overview). Building mode is BuildingInterior. */
export function Building({ building }: { building: BuildingDTO }) {
  const id = building.id;
  const hovered = useUiStore((s) => s.hovered?.kind === 'building' && s.hovered.id === id);
  const selected = useUiStore((s) => s.selected?.kind === 'building' && s.selected.id === id);
  const height = building.floors * building.floor_height;
  const body = useMemo(
    () => extrudePolygon(building.footprint, height),
    [building.footprint, height],
  );
  const lines = useMemo(() => floorLines(building), [building]);
  const halo = useMemo(() => flatPolygon(scaled(building.footprint, 1, 6)), [building.footprint]);
  const ref = useMemo(() => ({ kind: 'building' as const, id }), [id]);
  const hover = useMemo(() => hoverHandlers(ref), [ref]);
  const wall = useRef<MeshStandardMaterial>(null);
  const haloMesh = useRef<Mesh>(null);
  const haloMat = useRef<MeshBasicMaterial>(null);

  const base = building.color || buildingTypeColors[building.type];
  const color = useMemo(() => {
    const c = new Color(base);
    return hovered || selected ? c.offsetHSL(0, 0.05, 0.12) : c;
  }, [base, hovered, selected]);

  useEffect(
    () => () => {
      body.dispose();
      lines.dispose();
      halo.dispose();
    },
    [body, lines, halo],
  );

  useFrame(({ clock }) => {
    // Night windows: brighter with more people inside.
    if (wall.current) {
      const occ = environment.occupancy.get(id) ?? 0;
      wall.current.emissiveIntensity = environment.night * (0.25 + 1.6 * occ);
    }
    const alarm = environment.alarmBuildings.has(id);
    if (haloMesh.current) haloMesh.current.visible = alarm;
    if (alarm && haloMat.current) {
      haloMat.current.opacity = 0.25 + 0.45 * ((Math.sin(clock.elapsedTime * 4) + 1) / 2);
    }
  });

  const onDoubleClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > CLICK_TOLERANCE_PX) return;
    e.stopPropagation();
    useUiStore.getState().enterBuilding(id);
  };

  return (
    <group>
      <mesh
        geometry={body}
        castShadow
        receiveShadow
        userData={ref}
        onClick={selectOnClick(ref)}
        onDoubleClick={onDoubleClick}
        {...hover}
      >
        {/* ExtrudeGeometry groups: 0 = caps (roof), 1 = side walls. */}
        <meshStandardMaterial attach="material-0" color={color} roughness={0.8} metalness={0.1} />
        <meshStandardMaterial
          ref={wall}
          attach="material-1"
          color={color}
          roughness={0.75}
          metalness={0.1}
          emissive={WINDOW_LIGHT}
          emissiveMap={windowTexture(building.floor_height)}
          emissiveIntensity={0}
        />
        <Edges threshold={20} color="#c9d4e3" transparent opacity={0.35} />
        {selected && <Outlines screenspace thickness={3} color={SELECTION_COLOR} />}
      </mesh>
      <lineSegments geometry={lines}>
        <lineBasicMaterial color="#0b0e14" transparent opacity={0.55} />
      </lineSegments>
      <mesh ref={haloMesh} geometry={halo} position-y={0.1} visible={false} raycast={() => null}>
        <meshBasicMaterial
          ref={haloMat}
          color={ALARM_RED}
          transparent
          opacity={0.5}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}
