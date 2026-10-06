import { AdaptiveDpr, PerformanceMonitor } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { type ReactNode, useRef } from 'react';
import { useSceneStore } from '../store/scene';
import { useUiStore } from '../store/ui';
import { PerfOverlay } from '../widgets/PerfOverlay';
import { sceneColors } from '../theme';
import { Buildings } from './Buildings';
import { CameraRig } from './CameraRig';
import { CameraTour } from './CameraTour';
import { Ground } from './Ground';
import { Heatmap } from './Heatmap';
import { Labels } from './Labels';
import labelClasses from './labels.module.css';
import { DayNight } from './DayNight';
import { Effects } from './Effects';
import { CLICK_TOLERANCE_PX } from './cursor';
import { People } from './People';
import { PerfProbe } from './PerfProbe';
import { Roads } from './Roads';
import { RoomLabels } from './RoomLabels';
import { SelectionRing } from './SelectionRing';
import { Vehicles } from './Vehicles';
import { SceneTooltip } from './SceneTooltip';
import { LabelProjector } from './screenLabels';
import { SensorMarkers } from './SensorMarkers';
import { StreetLamps } from './StreetLamps';
import { Tracks } from './Tracks';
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
  const loaded = useSceneStore((s) => s.loaded);
  const layers = useUiStore((s) => s.layers);
  const showStats = useUiStore((s) => s.showStats);
  const down = useRef({ x: 0, y: 0 });
  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        // Fade in once the enterprise is loaded instead of popping in.
        opacity: loaded ? 1 : 0,
        transition: 'opacity 0.8s ease-out',
      }}
      onPointerDown={(e) => {
        down.current = { x: e.clientX, y: e.clientY };
      }}
    >
      <Canvas
        onPointerMissed={(e) => {
          // A click on empty space clears the selection; a camera drag does not.
          const moved = Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y);
          if (moved <= CLICK_TOLERANCE_PX) useUiStore.getState().clearSelection();
        }}
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ fov: 45, near: 1, far: 5000, position: [600, 400, 400] }}
        // Resolution may drop to half while the camera moves (AdaptiveDpr + controls regress).
        performance={{ min: 0.5 }}
      >
        {/* Sustained low FPS: bloom off first, then shadows. */}
        <PerformanceMonitor
          flipflops={3}
          onDecline={() => useUiStore.getState().degradeQuality()}
        />
        <AdaptiveDpr pixelated />
        <color attach="background" args={[sceneColors.background]} />
        <fog attach="fog" args={[sceneColors.fog, 700, 2200]} />
        <DayNight width={width} height={height} />
        <Ground width={width} height={height} />
        <CameraRig width={width} height={height} />
        <CameraTour />
        {layers.roads && (
          <>
            <Roads />
            <StreetLamps />
          </>
        )}
        {layers.zones && <Zones />}
        <Buildings />
        {layers.vehicles && <Vehicles />}
        {layers.sensors && <SensorMarkers />}
        {layers.people && <People />}
        <SelectionRing />
        <Tracks />
        {layers.heatmap && <Heatmap />}
        <LabelProjector />
        {children}
        <Effects />
        {showStats && <PerfProbe />}
      </Canvas>
      <div className={labelClasses.layer}>
        {layers.labels && (
          <>
            <Labels />
            <RoomLabels />
          </>
        )}
        <SceneTooltip />
        {showStats && <PerfOverlay />}
        {overlay}
      </div>
    </div>
  );
}
