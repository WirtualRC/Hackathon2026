import { Canvas } from '@react-three/fiber';
import type { ReactNode } from 'react';
import { useSceneStore } from '../store/scene';
import { sceneColors } from '../theme';
import { Buildings } from './Buildings';
import { CameraRig } from './CameraRig';
import { Ground } from './Ground';
import { Labels } from './Labels';
import labelClasses from './labels.module.css';
import { Lights } from './Lights';
import { Roads } from './Roads';
import { Vehicles } from './Vehicles';
import { SceneTooltip } from './SceneTooltip';
import { LabelProjector } from './screenLabels';
import { SensorMarkers } from './SensorMarkers';
import { Zones } from './Zones';

interface SceneProps {
  /** Extra 3D content inside the Canvas. */
  children?: ReactNode;
  /** Extra DOM labels anchored with `useScreenAnchor`. */
  overlay?: ReactNode;
}

/** Root 3D canvas plus the DOM label layer on top of it. */
export function Scene({ children, overlay }: SceneProps) {
  const { width, height } = useSceneStore((s) => s.site);
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <Canvas
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ fov: 45, near: 1, far: 5000, position: [600, 400, 400] }}
      >
        <color attach="background" args={[sceneColors.background]} />
        <fog attach="fog" args={[sceneColors.fog, 700, 2200]} />
        <Lights width={width} height={height} />
        <Ground width={width} height={height} />
        <CameraRig width={width} height={height} />
        <Roads />
        <Zones />
        <Buildings />
        <Vehicles />
        <SensorMarkers />
        <LabelProjector />
        {children}
      </Canvas>
      <div className={labelClasses.layer}>
        <Labels />
        <SceneTooltip />
        {overlay}
      </div>
    </div>
  );
}
