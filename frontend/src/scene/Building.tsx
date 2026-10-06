import { Edges } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import type { BuildingDTO } from '../api/sceneTypes';
import { buildingTypeColors } from '../theme';
import { setPointer } from './cursor';
import { extrudePolygon } from './geometry';

const HOVER_EMISSIVE = new Color('#3b5b7a');
const NO_EMISSIVE = new Color('#000000');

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

export function Building({ building }: BuildingProps) {
  const [hovered, setHovered] = useState(false);
  const height = building.floors * building.floor_height;
  const body = useMemo(
    () => extrudePolygon(building.footprint, height),
    [building.footprint, height],
  );
  const lines = useMemo(() => floorLines(building), [building]);
  const color = building.color || buildingTypeColors[building.type];
  const userData = useMemo(() => ({ kind: 'building', id: building.id }), [building.id]);

  useEffect(
    () => () => {
      body.dispose();
      lines.dispose();
    },
    [body, lines],
  );

  const onOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(true);
    setPointer(true);
  };
  const onOut = () => {
    setHovered(false);
    setPointer(false);
  };

  return (
    <group>
      <mesh
        geometry={body}
        castShadow
        receiveShadow
        userData={userData}
        onPointerOver={onOver}
        onPointerOut={onOut}
      >
        <meshStandardMaterial
          color={color}
          roughness={0.75}
          metalness={0.1}
          emissive={hovered ? HOVER_EMISSIVE : NO_EMISSIVE}
        />
        <Edges threshold={20} color="#c9d4e3" transparent opacity={0.35} />
      </mesh>
      <lineSegments geometry={lines}>
        <lineBasicMaterial color="#0b0e14" transparent opacity={0.55} />
      </lineSegments>
    </group>
  );
}
