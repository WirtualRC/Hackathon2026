import { useLayoutEffect, useMemo, useRef } from 'react';
import { type DirectionalLight, Object3D } from 'three';

interface LightsProps {
  width: number;
  height: number;
}

/** Hemisphere fill + one shadow-casting sun covering the whole site. */
export function Lights({ width, height }: LightsProps) {
  const sun = useRef<DirectionalLight>(null);
  const target = useMemo(() => new Object3D(), []);
  const cx = width / 2;
  const cz = -height / 2;
  const half = Math.max(width, height) * 0.75;

  useLayoutEffect(() => {
    if (sun.current) sun.current.target = target;
  }, [target]);

  return (
    <>
      <hemisphereLight args={['#a9bcd8', '#1a1f28', 0.9]} />
      <ambientLight intensity={0.15} />
      <primitive object={target} position={[cx, 0, cz]} />
      <directionalLight
        ref={sun}
        position={[cx - 250, 450, cz + 300]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.5}
        shadow-camera-left={-half}
        shadow-camera-right={half}
        shadow-camera-top={half}
        shadow-camera-bottom={-half}
        shadow-camera-near={10}
        shadow-camera-far={1500}
      />
    </>
  );
}
