import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import type { Group, Mesh } from 'three';
import type { VehicleDTO } from '../api/sceneTypes';
import { getSource } from '../store/source';
import { headingToRotationY, toVec3 } from './coords';
import {
  createPose,
  MAX_EXTRAPOLATION_REAL_MS,
  RENDER_DELAY_REAL_MS,
  samplePose,
} from './interpolation';
import { hoverHandlers, selectOnClick } from './cursor';
import { BEACON_GEOMETRY, BEACON_HEIGHT, BEACON_MATERIALS, BEACON_X } from './vehicleBeacon';
import { VehicleModel } from './vehicleModels';

/** One vehicle; pose is read from the active DataSource every frame (no React state). */
export function Vehicle({ dto }: { dto: VehicleDTO }) {
  const group = useRef<Group>(null);
  const beacon = useRef<Mesh>(null);
  const pose = useMemo(() => createPose(), []);
  const ref = useMemo(() => ({ kind: 'vehicle' as const, id: dto.id }), [dto.id]);
  const hover = useMemo(() => hoverHandlers(ref), [ref]);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const src = getSource();
    const rate = src.rate();
    const ok = samplePose(
      src.vehicleBuffer(dto.id),
      src.now() - RENDER_DELAY_REAL_MS * rate,
      pose,
      MAX_EXTRAPOLATION_REAL_MS * rate,
    );
    // Indoor vehicles (floor >= 1) are shown only in building mode (C-09).
    if (!ok || pose.status === 'offline' || pose.floor >= 1) {
      g.visible = false;
      return;
    }
    g.visible = true;
    toVec3(pose.x, pose.y, pose.floor, undefined, g.position);
    g.rotation.y = headingToRotationY(pose.heading);
    const m = BEACON_MATERIALS[pose.status];
    if (beacon.current && beacon.current.material !== m) beacon.current.material = m;
  });

  return (
    <group ref={group} visible={false} userData={ref} onClick={selectOnClick(ref)} {...hover}>
      <VehicleModel type={dto.type} />
      <mesh
        ref={beacon}
        geometry={BEACON_GEOMETRY}
        material={BEACON_MATERIALS.idle}
        position={[BEACON_X[dto.type], BEACON_HEIGHT[dto.type], 0]}
      />
    </group>
  );
}
