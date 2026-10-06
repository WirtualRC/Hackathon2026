import { Edges, Outlines } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import type { BuildingDTO } from '../api/sceneTypes';
import { useUiStore } from '../store/ui';
import { buildingTypeColors } from '../theme';
import { CLICK_TOLERANCE_PX, hoverHandlers, selectOnClick } from './cursor';
import { extrudePolygon } from './geometry';

const HOVER_EMISSIVE = new Color('#3b5b7a');
const NO_EMISSIVE = new Color('#000000');
export const SELECTION_COLOR = '#66d9ff';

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

interface BuildingProps {
  building: BuildingDTO;
}

/** Whole building as one extruded block (overview). Building mode is BuildingInterior. */
export function Building({ building }: BuildingProps) {
  const id = building.id;
  const hovered = useUiStore((s) => s.hovered?.kind === 'building' && s.hovered.id === id);
  const selected = useUiStore((s) => s.selected?.kind === 'building' && s.selected.id === id);
  const height = building.floors * building.floor_height;
  const body = useMemo(
    () => extrudePolygon(building.footprint, height),
    [building.footprint, height],
  );
  const lines = useMemo(() => floorLines(building), [building]);
  const color = building.color || buildingTypeColors[building.type];
  const ref = useMemo(() => ({ kind: 'building' as const, id }), [id]);
  const hover = useMemo(() => hoverHandlers(ref), [ref]);

  useEffect(
    () => () => {
      body.dispose();
      lines.dispose();
    },
    [body, lines],
  );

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
        <meshStandardMaterial
          color={color}
          roughness={0.75}
          metalness={0.1}
          emissive={hovered || selected ? HOVER_EMISSIVE : NO_EMISSIVE}
        />
        <Edges threshold={20} color="#c9d4e3" transparent opacity={0.35} />
        {selected && <Outlines screenspace thickness={3} color={SELECTION_COLOR} />}
      </mesh>
      <lineSegments geometry={lines}>
        <lineBasicMaterial color="#0b0e14" transparent opacity={0.55} />
      </lineSegments>
    </group>
  );
}
