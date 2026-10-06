import { useLayoutEffect, useMemo, useRef } from 'react';
import { BufferGeometry, Float32BufferAttribute, type InstancedMesh, Object3D } from 'three';
import type { RoadNodeDTO, RoadsDTO } from '../api/sceneTypes';
import { useSceneStore } from '../store/scene';
import { roadColors } from '../theme';

const ROAD_WIDTH = 8;
const ROAD_Y = 0.03;
const MARKING_Y = 0.06;
const DASH = 3;
const GAP = 4;
/** Spurs to docks and entrances are short and unmarked. */
const MIN_MARKED_LENGTH = 30;

interface RoadGeometries {
  surface: BufferGeometry;
  markings: BufferGeometry;
  joints: RoadNodeDTO[];
}

function buildRoads(roads: RoadsDTO): RoadGeometries {
  const byId = new Map(roads.nodes.map((n) => [n.id, n]));
  const quads: number[] = [];
  const dashes: number[] = [];
  const degree = new Map<string, number>();
  const half = ROAD_WIDTH / 2;

  for (const [ia, ib] of roads.edges) {
    const a = byId.get(ia);
    const b = byId.get(ib);
    if (!a || !b) continue;
    degree.set(ia, (degree.get(ia) ?? 0) + 1);
    degree.set(ib, (degree.get(ib) ?? 0) + 1);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy * half;
    const ny = ux * half;
    // Two CCW triangles seen from above; domain y -> -z.
    const p = [
      [a.x + nx, a.y + ny],
      [a.x - nx, a.y - ny],
      [b.x - nx, b.y - ny],
      [b.x + nx, b.y + ny],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) quads.push(p[i][0], ROAD_Y, -p[i][1]);

    if (len >= MIN_MARKED_LENGTH) {
      for (let t = half + GAP; t + DASH < len - half; t += DASH + GAP) {
        dashes.push(a.x + ux * t, MARKING_Y, -(a.y + uy * t));
        dashes.push(a.x + ux * (t + DASH), MARKING_Y, -(a.y + uy * (t + DASH)));
      }
    }
  }

  const surface = new BufferGeometry();
  surface.setAttribute('position', new Float32BufferAttribute(quads, 3));
  surface.computeVertexNormals();
  const markings = new BufferGeometry();
  markings.setAttribute('position', new Float32BufferAttribute(dashes, 3));
  // Round patches where roads meet or turn, so ribbon ends do not show gaps.
  const joints = roads.nodes.filter((n) => (degree.get(n.id) ?? 0) !== 2 || n.kind === 'junction');
  return { surface, markings, joints };
}

/** Whole road network: one merged surface mesh, one dashed marking geometry, instanced joints. */
export function Roads() {
  const roads = useSceneStore((s) => s.roads);
  const { surface, markings, joints } = useMemo(() => buildRoads(roads), [roads]);
  const jointsRef = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = jointsRef.current;
    if (!mesh) return;
    const o = new Object3D();
    joints.forEach((n, i) => {
      o.position.set(n.x, ROAD_Y + 0.005, -n.y);
      o.rotation.set(-Math.PI / 2, 0, 0);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.count = joints.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [joints]);

  useLayoutEffect(
    () => () => {
      surface.dispose();
      markings.dispose();
    },
    [surface, markings],
  );

  return (
    <group>
      <mesh geometry={surface} receiveShadow>
        <meshStandardMaterial color={roadColors.surface} roughness={0.95} />
      </mesh>
      <instancedMesh
        key={joints.length}
        ref={jointsRef}
        args={[undefined, undefined, Math.max(joints.length, 1)]}
        receiveShadow
        frustumCulled={false}
      >
        <circleGeometry args={[ROAD_WIDTH / 2, 20]} />
        <meshStandardMaterial color={roadColors.surface} roughness={0.95} />
      </instancedMesh>
      <lineSegments geometry={markings}>
        <lineBasicMaterial color={roadColors.marking} transparent opacity={0.6} />
      </lineSegments>
    </group>
  );
}
