import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { rng } from '../random';
import { clock, fx } from '../state';
import { MAX_REWIND } from '../storyTimeline';
import { unitBox, unitBoxEdges, unitSphere } from './geometry';
import { BAR_MAX, buildings, fillBars, OFFICE_FLOOR_H, OFFICE_SPLIT } from './layout';
import { glow } from './materials';
import { loops, movingVehicles, vehiclePose } from './traffic';

const routeMaterial = new THREE.MeshBasicMaterial({
  color: new THREE.Color('#22b8cf').multiplyScalar(1.6),
  transparent: true,
  opacity: 0,
  depthWrite: false,
});

/** Glowing route lines along the driving loops (transport chapter). */
function Routes() {
  const tubes = useMemo(
    () => loops.slice(0, 3).map((l) => new THREE.TubeGeometry(l, 700, 0.35, 5, true)),
    [],
  );
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    routeMaterial.opacity = fx.routes * 0.85;
    if (group.current) group.current.visible = fx.routes > 0.01;
  });
  return (
    <group ref={group} position={[0, 0.5, 0]} visible={false}>
      {tubes.map((g, i) => (
        <mesh key={i} geometry={g} material={routeMaterial} />
      ))}
    </group>
  );
}

const TRACKED = [0, 4, 5, 7];
const SAMPLES = 220;

/** Trails behind a few trucks over the last minutes (history chapter). */
function Tracks() {
  const size = useThree((s) => s.size);
  const lines = useMemo(
    () =>
      TRACKED.map(() => {
        const material = new LineMaterial({
          color: new THREE.Color('#ffc21a').multiplyScalar(1.4),
          linewidth: 3,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        const line = new Line2(new LineGeometry(), material);
        line.frustumCulled = false;
        return line;
      }),
    [],
  );
  const group = useRef<THREE.Group>(null);
  const buf = useMemo(() => new Float32Array(SAMPLES * 3), []);
  const p = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const on = fx.tracks > 0.01;
    if (group.current) group.current.visible = on;
    if (!on) return;
    lines.forEach((line, li) => {
      const v = movingVehicles[TRACKED[li]];
      for (let i = 0; i < SAMPLES; i++) {
        vehiclePose(v, clock.t - MAX_REWIND * (1 - i / (SAMPLES - 1)), p);
        buf[i * 3] = p.x;
        buf[i * 3 + 1] = 0.8;
        buf[i * 3 + 2] = p.z;
      }
      line.geometry.setPositions(buf);
      line.material.opacity = fx.tracks;
      line.material.resolution.set(size.width, size.height);
    });
  });

  return (
    <group ref={group} visible={false}>
      {lines.map((l, i) => (
        <primitive key={i} object={l} />
      ))}
    </group>
  );
}

const barFrame = new THREE.LineBasicMaterial({
  color: '#22b8cf',
  transparent: true,
  opacity: 0,
  depthWrite: false,
});
const barHot = new THREE.MeshBasicMaterial({
  color: new THREE.Color('#ffc21a').multiplyScalar(1.5),
});

function Bars() {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    barFrame.opacity = 0.6 * fx.bars;
    fillBars.forEach((b, i) => {
      const g = refs.current[i];
      if (!g) return;
      g.visible = fx.bars > 0.01;
      g.children[0].scale.y = Math.max(0.001, b.fill * BAR_MAX * fx.bars);
    });
  });
  return (
    <>
      {fillBars.map((b, i) => {
        const def = buildings.find((x) => x.id === b.id)!;
        return (
          <group
            key={b.id}
            ref={(g) => {
              refs.current[i] = g;
            }}
            position={[def.x, def.h + 2, def.z]}
            visible={false}
          >
            <mesh
              geometry={unitBox}
              material={b.fill > 0.85 ? barHot : glow.signal}
              scale={[8, 1, 8]}
            />
            <lineSegments geometry={unitBoxEdges} material={barFrame} scale={[9, BAR_MAX, 9]} />
          </group>
        );
      })}
    </>
  );
}

const office = buildings.find((b) => b.id === 'office')!;
const PEOPLE_PER_FLOOR = 9;

/** People inside the office floors, visible while the floors are pulled apart. */
function People() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const people = useMemo(() => {
    const r = rng(5);
    const n = office.floors ?? 1;
    return Array.from({ length: n * PEOPLE_PER_FLOOR }, (_, i) => ({
      floor: Math.floor(i / PEOPLE_PER_FLOOR),
      x: office.x + (r() - 0.5) * (office.w - 6),
      z: office.z + (r() - 0.5) * (office.d - 6),
      phase: r() * Math.PI * 2,
    }));
  }, []);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    m.visible = fx.officeSplit > 0.01;
    if (!m.visible) return;
    people.forEach((p, i) => {
      const y = p.floor * (OFFICE_FLOOR_H + OFFICE_SPLIT * fx.officeSplit) + 1.6;
      dummy.position.set(
        p.x + Math.sin(clock.t * 0.4 + p.phase) * 2,
        y,
        p.z + Math.cos(clock.t * 0.3 + p.phase) * 1.5,
      );
      dummy.scale.set(1.1, 1.8, 1.1).multiplyScalar(fx.officeSplit);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={ref}
      args={[unitSphere, glow.people, people.length]}
      frustumCulled={false}
      visible={false}
    />
  );
}

const wh2 = buildings.find((b) => b.id === 'wh2')!;

const alarmMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: {
    uTime: { value: 0 },
    uStrength: { value: 0 },
    uColor: { value: new THREE.Color('#ff4a2b') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vPos;
    void main() {
      vPos = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform float uStrength;
    uniform vec3 uColor;
    varying vec2 vPos;
    void main() {
      float d = length(vPos);
      float wave = fract((d - uTime * 28.0) / 46.0);
      float ring = smoothstep(0.0, 0.08, wave) * (1.0 - smoothstep(0.08, 0.22, wave));
      float fade = 1.0 - smoothstep(30.0, 120.0, d);
      float a = ring * fade * uStrength;
      if (a < 0.003) discard;
      gl_FragColor = vec4(uColor * 1.8, a);
    }
  `,
});

/** Red alarm rings spreading from warehouse 2 (incident chapter). */
function AlarmRings() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    alarmMaterial.uniforms.uTime.value = clock.t;
    alarmMaterial.uniforms.uStrength.value = fx.alert;
    if (ref.current) ref.current.visible = fx.alert > 0.01;
  });
  return (
    <mesh
      ref={ref}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[wh2.x, 0.3, wh2.z]}
      material={alarmMaterial}
      visible={false}
    >
      <planeGeometry args={[260, 260]} />
    </mesh>
  );
}

export function StoryFx() {
  return (
    <>
      <Routes />
      <Tracks />
      <Bars />
      <People />
      <AlarmRings />
    </>
  );
}
