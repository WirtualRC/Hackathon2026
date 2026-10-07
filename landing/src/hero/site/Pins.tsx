import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { backOut, clamp01 } from '../random';
import { clock, fx, intro } from '../state';
import { unitCylinder, unitSphere } from './geometry';
import { pins } from './layout';
import { glow, mat } from './materials';

const STICK = 7;

const headDay = mat.cobalt;

/** Sensor pins over the roofs. Cobalt by day, glowing cyan in dispatch mode; the first one raises the alarm. */
export function Pins() {
  const groups = useRef<(THREE.Group | null)[]>([]);
  const heads = useRef<(THREE.Mesh | null)[]>([]);

  useFrame(() => {
    const night = fx.dispatch > 0.5;
    pins.forEach((_, i) => {
      const g = groups.current[i];
      const head = heads.current[i];
      if (!g || !head) return;
      const k = backOut(clamp01((intro.props - 0.55 - i * 0.025) / 0.25), 2);
      g.visible = k > 0.001;
      g.scale.setScalar(Math.max(k, 0.001));
      const alarm = i === 0 && fx.alert > 0.05;
      head.material = alarm ? glow.alert : night ? glow.signal : headDay;
      const pulse = alarm ? 1 + 0.35 * Math.abs(Math.sin(clock.t * 5)) : 1;
      head.scale.setScalar(2.6 * pulse * (alarm ? 1.4 : 1));
    });
  });

  return (
    <>
      {pins.map((p, i) => (
        <group
          key={p.id}
          ref={(g) => {
            groups.current[i] = g;
          }}
          position={[p.x, p.y, p.z]}
        >
          <mesh geometry={unitCylinder} material={mat.dark} scale={[0.22, STICK, 0.22]} />
          <mesh
            ref={(m) => {
              heads.current[i] = m;
            }}
            geometry={unitSphere}
            material={headDay}
            position={[0, STICK + 1, 0]}
            castShadow
          />
        </group>
      ))}
    </>
  );
}
