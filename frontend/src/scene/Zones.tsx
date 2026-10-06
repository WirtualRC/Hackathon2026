import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { BufferGeometry, Float32BufferAttribute, type MeshBasicMaterial } from 'three';
import type { ZoneDTO } from '../api/sceneTypes';
import { useSceneStore } from '../store/scene';
import { zoneColors } from '../theme';
import { flatPolygon } from './geometry';

const BASE_Y = 0.045;
const FILL_OPACITY = 0.16;

function outline(zone: ZoneDTO, y: number): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute(
    'position',
    new Float32BufferAttribute(
      zone.polygon.flatMap(([x, py]) => [x, y, -py]),
      3,
    ),
  );
  return g;
}

/** One ground zone. Danger zones pulse; speed-limit zones are a dashed outline only. */
function Zone({ zone, y }: { zone: ZoneDTO; y: number }) {
  const color = zoneColors[zone.type];
  const dashed = zone.type === 'speed_limit';
  const fill = useMemo(() => (dashed ? null : flatPolygon(zone.polygon)), [dashed, zone.polygon]);
  const line = useMemo(() => outline(zone, y + 0.002), [zone, y]);
  const mat = useRef<MeshBasicMaterial>(null);

  useEffect(
    () => () => {
      fill?.dispose();
      line.dispose();
    },
    [fill, line],
  );

  useFrame(({ clock }) => {
    if (zone.type !== 'danger' || !mat.current) return;
    mat.current.opacity = 0.1 + 0.22 * ((Math.sin(clock.elapsedTime * 3) + 1) / 2);
  });

  return (
    <group>
      {fill && (
        <mesh geometry={fill} position-y={y} renderOrder={1}>
          <meshBasicMaterial
            ref={mat}
            color={color}
            transparent
            opacity={FILL_OPACITY}
            depthWrite={false}
          />
        </mesh>
      )}
      <lineLoop geometry={line} onUpdate={(l) => dashed && l.computeLineDistances()}>
        {dashed ? (
          <lineDashedMaterial color={color} dashSize={6} gapSize={4} transparent opacity={0.5} />
        ) : (
          <lineBasicMaterial color={color} transparent opacity={0.7} />
        )}
      </lineLoop>
    </group>
  );
}

export function Zones() {
  const zones = useSceneStore((s) => s.zones);
  return (
    <group>
      {zones
        .filter((z) => z.floor === 0)
        .map((zone, i) => (
          // Small per-zone lift avoids z-fighting where zones overlap.
          <Zone key={zone.id} zone={zone} y={BASE_Y + i * 0.004} />
        ))}
    </group>
  );
}
