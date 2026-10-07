import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { fx, intro } from '../state';
import { waveFront, WAVE_RADIUS } from '../wave';
import { unitBox } from './geometry';
import { apron, parking, podium, roads, yard } from './layout';
import { groundColor, mat } from './materials';

function roundedRect(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Paved surfaces fade in with the general plan, as if the drawing gets filled. */
const paveMaterials = [mat.road, mat.yard];
for (const m of paveMaterials) m.transparent = true;

/** Unlit, so the table matches the page background exactly; shadows go on a separate layer. */
const groundMaterial = new THREE.MeshBasicMaterial();
const groundShadow = new THREE.ShadowMaterial({ color: '#13203b', opacity: 0.14 });

/** Base table, podium, paving and the rise shock ring. */
export function Ground() {
  const podiumGeometry = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(roundedRect(podium.w, podium.d, podium.radius), {
      depth: podium.h,
      bevelEnabled: true,
      bevelSize: 0.8,
      bevelThickness: 0.8,
      bevelSegments: 2,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(podium.x, -podium.h - 0.8, podium.z);
    return g;
  }, []);

  useFrame(() => {
    groundMaterial.color.lerpColors(groundColor.day, groundColor.night, fx.dispatch);
    const pave = Math.min(1, Math.max(0, (intro.plan - 0.35) / 0.65));
    for (const m of paveMaterials) m.opacity = pave;
  });

  return (
    <>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -podium.h - 0.8, 0]}
        material={groundMaterial}
      >
        <planeGeometry args={[8000, 8000]} />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -podium.h - 0.75, 0]}
        material={groundShadow}
        receiveShadow
      >
        <planeGeometry args={[1200, 1200]} />
      </mesh>
      <mesh geometry={podiumGeometry} material={mat.podium} receiveShadow castShadow />
      {roads.map((r, i) => {
        const [[x0, z0], [x1, z1]] = r.points;
        const horizontal = z0 === z1;
        const len = Math.abs(horizontal ? x1 - x0 : z1 - z0) + r.width;
        return (
          <mesh
            key={i}
            geometry={unitBox}
            material={mat.road}
            position={[(x0 + x1) / 2, 0, (z0 + z1) / 2]}
            scale={horizontal ? [len, 0.06, r.width] : [r.width, 0.06, len]}
            receiveShadow
          />
        );
      })}
      {[yard, apron, parking].map((a, i) => (
        <mesh
          key={i}
          geometry={unitBox}
          material={mat.yard}
          position={[(a.x0 + a.x1) / 2, 0, (a.z0 + a.z1) / 2]}
          scale={[a.x1 - a.x0, 0.04, a.z1 - a.z0]}
          receiveShadow
        />
      ))}
      <RiseRing />
    </>
  );
}

const ringMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: {
    uRadius: { value: 0 },
    uStrength: { value: 0 },
    uColor: { value: new THREE.Color('#13203b') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vPos;
    void main() {
      vPos = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uRadius;
    uniform float uStrength;
    uniform vec3 uColor;
    varying vec2 vPos;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      float d = length(vPos);
      float band = smoothstep(uRadius - 26.0, uRadius - 2.0, d) * (1.0 - smoothstep(uRadius - 2.0, uRadius + 3.0, d));
      float grain = 0.65 + 0.35 * hash(floor(vPos * 0.9));
      float a = band * grain * uStrength * 0.22;
      if (a < 0.002) discard;
      gl_FragColor = vec4(uColor, a);
    }
  `,
});

/** A dusty ring that runs outward with the rise wave. */
function RiseRing() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const r = waveFront(intro.rise);
    ringMaterial.uniforms.uRadius.value = r;
    ringMaterial.uniforms.uStrength.value =
      intro.rise > 0 && r < WAVE_RADIUS + 30 ? Math.min(1, intro.rise * 12) : 0;
    if (ref.current) ref.current.visible = ringMaterial.uniforms.uStrength.value > 0;
  });
  return (
    <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.15, 0]} material={ringMaterial}>
      <planeGeometry args={[620, 620]} />
    </mesh>
  );
}
