import { Canvas } from '@react-three/fiber';
import type { ReactNode } from 'react';
import { DEFAULT_SITE, sceneColors } from '../theme';
import { CameraRig } from './CameraRig';
import { Ground } from './Ground';
import { Lights } from './Lights';

interface SceneProps {
  width?: number;
  height?: number;
  children?: ReactNode;
}

/** Root 3D canvas: background, fog, lights, ground and camera. */
export function Scene({
  width = DEFAULT_SITE.width,
  height = DEFAULT_SITE.height,
  children,
}: SceneProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ fov: 45, near: 1, far: 5000, position: [600, 400, 400] }}
    >
      <color attach="background" args={[sceneColors.background]} />
      <fog attach="fog" args={[sceneColors.fog, 700, 2200]} />
      <Lights width={width} height={height} />
      <Ground width={width} height={height} />
      <CameraRig width={width} height={height} />
      {children}
    </Canvas>
  );
}
