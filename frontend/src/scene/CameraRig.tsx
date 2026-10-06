import { CameraControls } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Box3, Vector3 } from 'three';
import { useUiStore } from '../store/ui';
import { floorElevation } from './coords';
import { vehiclePoseNow } from './objectFocus';

interface CameraRigProps {
  width: number;
  height: number;
}

const BOUNDARY_MARGIN = 60;

/** Orbit camera limited to the site, registered in the UI store for `flyTo`. */
export function CameraRig({ width, height }: CameraRigProps) {
  const ref = useRef<CameraControls>(null);
  const setControls = useUiStore((s) => s.setControls);

  useEffect(() => {
    const controls = ref.current;
    if (!controls) return;
    controls.setBoundary(
      new Box3(
        new Vector3(-BOUNDARY_MARGIN, -5, -height - BOUNDARY_MARGIN),
        new Vector3(width + BOUNDARY_MARGIN, 40, BOUNDARY_MARGIN),
      ),
    );
    // Three-quarter view from the south-east over the site centre.
    const cx = width / 2;
    const cz = -height / 2;
    void controls.setLookAt(cx + 260, 380, cz + 520, cx, 0, cz, false);
    setControls(controls);
    // Dev aid for screenshots: ?look=x,y[,distance[,polar[,azimuth]]] in domain metres.
    const look = import.meta.env.DEV ? new URLSearchParams(location.search).get('look') : null;
    if (look) {
      const [x, y, distance, polar, azimuth] = look.split(',').map(Number);
      controls.smoothTime = 0;
      useUiStore.getState().flyTo({ x, y, distance, polar, azimuth });
      controls.smoothTime = 0.5;
    }
    return () => setControls(null);
  }, [width, height, setControls]);

  // "Follow": keep the target on the vehicle, camera offset unchanged (user can still orbit).
  useFrame(() => {
    const id = useUiStore.getState().followVehicleId;
    const controls = ref.current;
    if (id === null || !controls) return;
    const p = vehiclePoseNow(id);
    if (p) void controls.moveTo(p.x, floorElevation(p.floor), -p.y, false);
  });

  return (
    <CameraControls
      ref={ref}
      makeDefault
      minDistance={20}
      maxDistance={900}
      maxPolarAngle={1.35}
      smoothTime={0.5}
      dollyToCursor
      regress
    />
  );
}
