import { useFrame } from '@react-three/fiber';
import { type RefObject, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { fx, intro, sceneFlags, story } from '../state';
import { riseScale } from '../wave';
import {
  sawRoof,
  unitBox,
  unitBoxEdges,
  unitCone,
  unitCylinder,
  unitCylinderEdges,
} from './geometry';
import { type BuildingDef, buildings, DOCKS, dockX, OFFICE_FLOOR_H, OFFICE_SPLIT } from './layout';
import { edgeMaterial, mat } from './materials';

type V3 = [number, number, number];

function Box({
  p,
  s,
  m,
  edges = false,
  r,
}: {
  p: V3;
  s: V3;
  m: THREE.Material;
  edges?: boolean;
  r?: V3;
}) {
  return (
    <>
      <mesh
        geometry={unitBox}
        material={m}
        position={p}
        scale={s}
        rotation={r}
        castShadow
        receiveShadow
      />
      {edges && (
        <lineSegments
          geometry={unitBoxEdges}
          material={edgeMaterial}
          position={p}
          scale={s}
          rotation={r}
        />
      )}
    </>
  );
}

function Cylinder({
  p,
  r,
  h,
  m,
  edges = false,
}: {
  p: V3;
  r: number;
  h: number;
  m: THREE.Material;
  edges?: boolean;
}) {
  return (
    <>
      <mesh
        geometry={unitCylinder}
        material={m}
        position={p}
        scale={[r * 2, h, r * 2]}
        castShadow
        receiveShadow
      />
      {edges && (
        <lineSegments
          geometry={unitCylinderEdges}
          material={edgeMaterial}
          position={p}
          scale={[r * 2, h, r * 2]}
        />
      )}
    </>
  );
}

function Crossdock({ b }: { b: BuildingDef }) {
  const { w, d, h } = b;
  return (
    <>
      <Box p={[0, 0, 0]} s={[w, h, d]} m={mat.wall} edges />
      <Box p={[0, h, 0]} s={[w + 0.8, 0.7, d + 0.8]} m={mat.roof} />
      {[-14, -5, 4, 13].map((z) => (
        <Box key={z} p={[0, h + 0.7, z]} s={[w - 24, 0.35, 2.2]} m={mat.glass} />
      ))}
      {[-60, -22, 30, 66].map((x) => (
        <Box key={x} p={[x, h + 0.7, 17]} s={[5, 1.8, 3.4]} m={mat.rib} />
      ))}
      {Array.from({ length: DOCKS }, (_, i) => (
        <Box key={i} p={[dockX(i) - b.x, 1.1, d / 2]} s={[3.8, 4.4, 0.5]} m={mat.dark} />
      ))}
      <Box p={[0, 5.8, d / 2 + 1.6]} s={[w - 6, 0.4, 3.2]} m={mat.roof} />
      {[-50, 0, 50].map((x) => (
        <Box key={x} p={[x, 0.8, -d / 2]} s={[6, 5.5, 0.5]} m={mat.dark} />
      ))}
    </>
  );
}

function Highbay({ b }: { b: BuildingDef }) {
  const { w, d, h } = b;
  const ribsZ = useMemo(() => {
    const out: number[] = [];
    for (let z = -d / 2 + 3; z <= d / 2 - 3; z += 4) out.push(z);
    return out;
  }, [d]);
  const ribsX = useMemo(() => {
    const out: number[] = [];
    for (let x = -w / 2 + 3; x <= w / 2 - 3; x += 4) out.push(x);
    return out;
  }, [w]);
  return (
    <>
      <Box p={[0, 0, 0]} s={[w, h, d]} m={mat.wall} edges />
      {ribsZ.map((z) => (
        <group key={z}>
          <Box p={[w / 2 + 0.25, 0, z]} s={[0.5, h - 3.6, 0.7]} m={mat.rib} />
          <Box p={[-w / 2 - 0.25, 0, z]} s={[0.5, h - 3.6, 0.7]} m={mat.rib} />
        </group>
      ))}
      {ribsX.map((x) => (
        <group key={x}>
          <Box p={[x, 0, d / 2 + 0.25]} s={[0.7, h - 3.6, 0.5]} m={mat.rib} />
          <Box p={[x, 0, -d / 2 - 0.25]} s={[0.7, h - 3.6, 0.5]} m={mat.rib} />
        </group>
      ))}
      <Box p={[0, h - 3.6, 0]} s={[w + 1.2, 2.6, d + 1.2]} m={mat.cobalt} />
      <Box p={[0, h, 0]} s={[w + 0.6, 0.6, d + 0.6]} m={mat.roof} />
    </>
  );
}

function Warehouse({ b }: { b: BuildingDef }) {
  const { w, d, h } = b;
  return (
    <>
      <Box p={[0, 0, 0]} s={[w, h, d]} m={mat.wall} edges />
      <Box p={[0, h, 0]} s={[w + 0.8, 0.6, d + 0.8]} m={mat.roof} />
      {b.roof === 'solar'
        ? [-15, -10, -5, 0, 5, 10, 15].map((z) => (
            <Box key={z} p={[0, h + 1, z]} s={[w - 8, 0.25, 3.4]} m={mat.solar} r={[-0.3, 0, 0]} />
          ))
        : [-12, 0, 12].map((z) => (
            <Box key={z} p={[0, h + 0.6, z]} s={[w - 14, 0.4, 2.4]} m={mat.glass} />
          ))}
      {[-24, -8, 8, 24].map((x) => (
        <Box key={x} p={[x, 0, -d / 2]} s={[5, 5, 0.5]} m={mat.dark} />
      ))}
    </>
  );
}

function Workshop({ b }: { b: BuildingDef }) {
  const { w, d, h } = b;
  const teeth = 6;
  const roof = useMemo(() => sawRoof(w, d, teeth, 4.5), [w, d]);
  const td = d / teeth;
  return (
    <>
      <Box p={[0, 0, 0]} s={[w, h, d]} m={mat.wall} edges />
      <mesh geometry={roof} material={mat.roof} position={[0, h, 0]} castShadow receiveShadow />
      {Array.from({ length: teeth }, (_, i) => (
        <Box
          key={i}
          p={[0, h + 0.3, -d / 2 + i * td + 0.15]}
          s={[w - 0.4, 3.8, 0.3]}
          m={mat.glass}
        />
      ))}
      <Box p={[-w / 2 + 10, 0, d / 2]} s={[8, 7, 0.5]} m={mat.dark} />
      <Box p={[w / 2 - 10, 0, d / 2]} s={[8, 7, 0.5]} m={mat.dark} />
    </>
  );
}

function Office({ b, floors }: { b: BuildingDef; floors: RefObject<(THREE.Group | null)[]> }) {
  const { w, d } = b;
  const n = b.floors ?? 1;
  return (
    <>
      {Array.from({ length: n + 1 }, (_, i) => (
        <group
          key={i}
          ref={(g) => {
            floors.current[i] = g;
          }}
          position={[0, i * OFFICE_FLOOR_H, 0]}
        >
          {i < n ? (
            <>
              <Box p={[0, 0, 0]} s={[w, 0.7, d]} m={mat.wall} edges />
              <Box
                p={[0, 0.7, 0]}
                s={[w - 1.4, OFFICE_FLOOR_H - 0.7, d - 1.4]}
                m={mat.glass}
                edges
              />
              {[-w / 2 + 0.5, w / 2 - 0.5].map((x) =>
                [-d / 2 + 0.5, d / 2 - 0.5].map((z) => (
                  <Box
                    key={`${x}:${z}`}
                    p={[x, 0.7, z]}
                    s={[1, OFFICE_FLOOR_H - 0.7, 1]}
                    m={mat.wall}
                  />
                )),
              )}
            </>
          ) : (
            <>
              <Box p={[0, 0, 0]} s={[w + 0.6, 0.9, d + 0.6]} m={mat.wall} edges />
              <Box p={[4, 0.9, -2]} s={[9, 2.6, 7]} m={mat.rib} />
            </>
          )}
        </group>
      ))}
    </>
  );
}

function Boiler({ b }: { b: BuildingDef }) {
  const { w, d, h } = b;
  return (
    <>
      <Box p={[0, 0, 0]} s={[w, h, d]} m={mat.wall} edges />
      <Box p={[0, h, 0]} s={[w + 0.6, 0.6, d + 0.6]} m={mat.roof} />
      <Cylinder p={[w / 2 - 4, 0, -d / 2 + 4]} r={1.8} h={34} m={mat.wall} edges />
      <Cylinder p={[w / 2 - 4, 28, -d / 2 + 4]} r={1.85} h={2} m={mat.alert} />
      <Cylinder p={[w / 2 - 4, 32, -d / 2 + 4]} r={1.85} h={2} m={mat.alert} />
    </>
  );
}

function Garage({ b }: { b: BuildingDef }) {
  const { w, d, h } = b;
  return (
    <>
      <Box p={[0, 0, 0]} s={[w, h, d]} m={mat.wall} edges />
      <Box p={[0, h, 0]} s={[w + 0.6, 0.5, d + 0.6]} m={mat.roof} />
      {[-13.5, -4.5, 4.5, 13.5].map((x) => (
        <Box key={x} p={[x, 0, -d / 2]} s={[6.5, 5.5, 0.5]} m={mat.dark} />
      ))}
    </>
  );
}

function Checkpoint({ b, barrier }: { b: BuildingDef; barrier: RefObject<THREE.Group | null> }) {
  const { w, d, h } = b;
  // The road centre is 13 m west of the booth.
  return (
    <>
      <Box p={[0, 0, 0]} s={[w, h, d]} m={mat.wall} edges />
      <Box p={[0, 1.2, 0]} s={[w + 0.1, 1.8, d - 2]} m={mat.glass} />
      <Box p={[-10, 6.2, 0]} s={[26, 0.6, 12]} m={mat.wall} edges />
      {[-22, 2].map((x) => (
        <Box key={x} p={[x, 0, 0]} s={[0.8, 6.2, 0.8]} m={mat.rib} />
      ))}
      <group ref={barrier} position={[-w / 2 - 0.6, 1.1, -3]}>
        <Box p={[-4.6, 0, 0]} s={[9.2, 0.35, 0.35]} m={mat.alert} />
      </group>
    </>
  );
}

function Silos() {
  const spots: [number, number][] = [
    [-7, -7],
    [7, -7],
    [-7, 7],
    [7, 7],
  ];
  return (
    <>
      {spots.map(([x, z]) => (
        <group key={`${x}:${z}`} position={[x, 0, z]}>
          <Cylinder p={[0, 0, 0]} r={5.6} h={21} m={mat.wall} edges />
          <mesh
            geometry={unitCone}
            material={mat.roof}
            position={[0, 21, 0]}
            scale={[11.4, 3.4, 11.4]}
            castShadow
          />
        </group>
      ))}
      <Box p={[0, 23, 0]} s={[2.2, 1.2, 16]} m={mat.rib} />
      <Box p={[0, 23, 0]} s={[16, 1.2, 2.2]} m={mat.rib} />
    </>
  );
}

function Tower() {
  return (
    <>
      {[
        [-3, -3],
        [3, -3],
        [-3, 3],
        [3, 3],
      ].map(([x, z]) => (
        <Cylinder key={`${x}:${z}`} p={[x, 0, z]} r={0.4} h={21} m={mat.rib} />
      ))}
      <Cylinder p={[0, 20, 0]} r={5.2} h={7} m={mat.wall} edges />
      <mesh
        geometry={unitCone}
        material={mat.cobalt}
        position={[0, 27, 0]}
        scale={[10.6, 3, 10.6]}
        castShadow
      />
    </>
  );
}

/** Everything that rises out of the ground, plus office floors and the checkpoint barrier. */
export function Buildings() {
  const groups = useRef<(THREE.Group | null)[]>([]);
  const floors = useRef<(THREE.Group | null)[]>([]);
  const barrier = useRef<THREE.Group | null>(null);

  useFrame(() => {
    buildings.forEach((b, i) => {
      const g = groups.current[i];
      if (!g) return;
      const s = riseScale(intro.rise, b.x, b.z);
      g.visible = s > 0.001;
      g.scale.y = Math.max(s, 0.001);
    });
    const split = fx.officeSplit;
    floors.current.forEach((g, i) => {
      if (g)
        g.position.y =
          i * OFFICE_FLOOR_H +
          i * OFFICE_SPLIT * split +
          (i === floors.current.length - 1 ? 10 * split : 0);
    });
    if (barrier.current) barrier.current.rotation.z = -fx.barrier * 1.35;
  });

  const hoverable = (id: string) => ({
    onPointerOver: (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      if (sceneFlags.introDone && story.p < 0.01) sceneFlags.hovered = id;
    },
    onPointerOut: () => {
      if (sceneFlags.hovered === id) sceneFlags.hovered = null;
    },
  });

  return (
    <>
      {buildings.map((b, i) => (
        <group
          key={b.id}
          ref={(g) => {
            groups.current[i] = g;
          }}
          position={[b.x, 0, b.z]}
          {...hoverable(b.id)}
        >
          {b.kind === 'crossdock' && <Crossdock b={b} />}
          {b.kind === 'highbay' && <Highbay b={b} />}
          {b.kind === 'warehouse' && <Warehouse b={b} />}
          {b.kind === 'workshop' && <Workshop b={b} />}
          {b.kind === 'office' && <Office b={b} floors={floors} />}
          {b.kind === 'boiler' && <Boiler b={b} />}
          {b.kind === 'garage' && <Garage b={b} />}
          {b.kind === 'checkpoint' && <Checkpoint b={b} barrier={barrier} />}
          {b.kind === 'silos' && <Silos />}
          {b.kind === 'tower' && <Tower />}
        </group>
      ))}
      <HoverOutline />
    </>
  );
}

const outlineMaterial = new THREE.LineBasicMaterial({
  color: '#2647f0',
  transparent: true,
  opacity: 0.9,
});

function HoverOutline() {
  const ref = useRef<THREE.LineSegments>(null);
  useFrame(() => {
    const l = ref.current;
    if (!l) return;
    const b = buildings.find((x) => x.id === sceneFlags.hovered);
    l.visible = !!b && story.p < 0.01;
    if (!b) return;
    l.position.set(b.x, -0.05, b.z);
    l.scale.set(b.w + 2, b.h + 1.5, b.d + 2);
  });
  return (
    <lineSegments ref={ref} geometry={unitBoxEdges} material={outlineMaterial} visible={false} />
  );
}
