import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import type { Sprite, SpriteMaterial } from 'three';
import type { BuildingDTO, SensorDTO } from '../api/sceneTypes';
import type { SensorStatus } from '../api/wsTypes';
import { useSceneStore } from '../store/scene';
import { getSource } from '../store/source';
import { useUiStore } from '../store/ui';
import { setPointer } from './cursor';
import { alarmRingTexture, sensorIconTexture } from './iconTextures';
import { OUTDOOR_SENSOR_TYPES, sensorMarkerPosition } from './sensorPlacement';

/** Sprite size as a fraction of the viewport (sizeAttenuation off ≈ 34 px at 1080p). */
const MARKER_SCALE = 0.026;

interface MarkerProps {
  dto: SensorDTO;
  building: BuildingDTO | undefined;
  interior: boolean;
}

function SensorMarker({ dto, building, interior }: MarkerProps) {
  const position = useMemo(
    () => sensorMarkerPosition(dto, building, interior),
    [dto, building, interior],
  );
  const icon = useRef<SpriteMaterial>(null);
  const ringMat = useRef<SpriteMaterial>(null);
  const ring = useRef<Sprite>(null);
  const status = useRef<SensorStatus | null>(null);
  const ref = useMemo(() => ({ kind: 'sensor' as const, id: dto.id }), [dto.id]);

  useFrame(({ clock }) => {
    const mat = icon.current;
    if (!mat) return;
    const st = getSource().sensor(dto.id)?.status ?? 'offline';
    if (st !== status.current) {
      status.current = st;
      mat.map = sensorIconTexture(dto.type, st);
      mat.opacity = st === 'offline' ? 0.55 : 1;
      mat.needsUpdate = true;
      if (ring.current) ring.current.visible = st === 'alarm';
    }
    if (st === 'alarm' && ring.current && ringMat.current) {
      const k = (clock.elapsedTime * 1.2) % 1;
      ring.current.scale.setScalar(MARKER_SCALE * (1.1 + k * 1.8));
      ringMat.current.opacity = 1 - k;
    }
  });

  return (
    <group position={position}>
      <sprite ref={ring} scale={MARKER_SCALE} visible={false} renderOrder={2}>
        <spriteMaterial
          ref={ringMat}
          map={alarmRingTexture()}
          sizeAttenuation={false}
          transparent
          depthWrite={false}
        />
      </sprite>
      <sprite
        scale={MARKER_SCALE}
        renderOrder={3}
        userData={ref}
        onPointerOver={(e) => {
          e.stopPropagation();
          useUiStore.getState().setHovered(ref);
          setPointer(true);
        }}
        onPointerOut={() => {
          useUiStore.getState().clearHovered(ref);
          setPointer(false);
        }}
      >
        <spriteMaterial
          ref={icon}
          map={sensorIconTexture(dto.type, 'ok')}
          sizeAttenuation={false}
          transparent
        />
      </sprite>
    </group>
  );
}

/**
 * Overview: only outdoor sensors (LPR cameras, dock gates). Building mode: every sensor
 * of the focused building's active floor (street-level sensors count as floor 1).
 */
export function SensorMarkers() {
  const sensors = useSceneStore((s) => s.sensors);
  const buildingsById = useSceneStore((s) => s.buildingsById);
  const focused = useUiStore((s) => s.focusedBuildingId);
  const floor = useUiStore((s) => s.activeFloor);

  const visible = useMemo(
    () =>
      focused === null
        ? sensors.filter((s) => OUTDOOR_SENSOR_TYPES.has(s.type))
        : sensors.filter((s) => s.building_id === focused && Math.max(s.floor, 1) === floor),
    [sensors, focused, floor],
  );

  return (
    <group>
      {visible.map((s) => (
        <SensorMarker
          key={s.id}
          dto={s}
          building={s.building_id !== null ? buildingsById.get(s.building_id) : undefined}
          interior={focused !== null}
        />
      ))}
    </group>
  );
}
