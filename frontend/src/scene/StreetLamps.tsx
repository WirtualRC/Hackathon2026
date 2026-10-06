import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { type InstancedMesh, type MeshStandardMaterial, Object3D } from 'three';
import type { BuildingDTO, RoadsDTO } from '../api/sceneTypes';
import { pointInPolygon } from '../lib/polygon';
import { useSceneStore } from '../store/scene';
import { environment } from './environment';

const SPACING = 32;
const SIDE_OFFSET = 6;
const POLE_HEIGHT = 6;
const MIN_EDGE = 40;
const CLEAR_OF_JUNCTION = 10;

/** Lamp positions along longer road edges, alternating sides, away from junctions. */
function lampPositions(roads: RoadsDTO, buildings: BuildingDTO[]): [number, number][] {
  const byId = new Map(roads.nodes.map((n) => [n.id, n]));
  const out: [number, number][] = [];
  for (const [ia, ib] of roads.edges) {
    const a = byId.get(ia);
    const b = byId.get(ib);
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < MIN_EDGE) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    let side = 1;
    for (let t = CLEAR_OF_JUNCTION; t <= len - CLEAR_OF_JUNCTION; t += SPACING) {
      const x = a.x + ux * t - uy * SIDE_OFFSET * side;
      const y = a.y + uy * t + ux * SIDE_OFFSET * side;
      side = -side;
      if (buildings.some((bl) => pointInPolygon(x, y, bl.footprint))) continue;
      out.push([x, y]);
    }
  }
  return out;
}

const DUMMY = new Object3D();

/** Street lights: instanced poles and heads; heads glow at night (bloom). */
export function StreetLamps() {
  const roads = useSceneStore((s) => s.roads);
  const buildings = useSceneStore((s) => s.buildings);
  const points = useMemo(() => lampPositions(roads, buildings), [roads, buildings]);
  const poles = useRef<InstancedMesh>(null);
  const heads = useRef<InstancedMesh>(null);
  const headMat = useRef<MeshStandardMaterial>(null);

  useLayoutEffect(() => {
    points.forEach(([x, y], i) => {
      DUMMY.position.set(x, POLE_HEIGHT / 2, -y);
      DUMMY.updateMatrix();
      poles.current?.setMatrixAt(i, DUMMY.matrix);
      DUMMY.position.set(x, POLE_HEIGHT + 0.2, -y);
      DUMMY.updateMatrix();
      heads.current?.setMatrixAt(i, DUMMY.matrix);
    });
    for (const m of [poles.current, heads.current]) {
      if (!m) continue;
      m.count = points.length;
      m.instanceMatrix.needsUpdate = true;
    }
  }, [points]);

  useFrame(() => {
    if (headMat.current) headMat.current.emissiveIntensity = 0.1 + 4 * environment.night;
  });

  const n = Math.max(points.length, 1);
  return (
    <group>
      <instancedMesh
        key={`p${n}`}
        ref={poles}
        args={[undefined, undefined, n]}
        frustumCulled={false}
        raycast={() => null}
      >
        <cylinderGeometry args={[0.12, 0.16, POLE_HEIGHT, 6]} />
        <meshStandardMaterial color="#495057" roughness={0.7} />
      </instancedMesh>
      <instancedMesh
        key={`h${n}`}
        ref={heads}
        args={[undefined, undefined, n]}
        frustumCulled={false}
        raycast={() => null}
      >
        <sphereGeometry args={[0.45, 10, 8]} />
        <meshStandardMaterial
          ref={headMat}
          color="#fff3d6"
          emissive="#ffd38a"
          emissiveIntensity={0.1}
          toneMapped={false}
        />
      </instancedMesh>
    </group>
  );
}
