import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import {
  type AmbientLight,
  Color,
  type DirectionalLight,
  type Fog,
  type HemisphereLight,
  Object3D,
} from 'three';
import { useSceneStore } from '../store/scene';
import { getSource } from '../store/source';
import { useUiStore } from '../store/ui';
import { hourOf, lighting, skyColor, sunColor } from './sunlight';
import { environment } from './environment';

const SKY = new Color();
const SUN = new Color();
const SUN_DISTANCE = 650;
/** Moon: fixed, high in the south-west. */
const MOON_ELEVATION = 0.9;
const MOON_AZIMUTH = -2.3;
const REFRESH_MS = 1000;

/** Recomputes building occupancy and alarm set from the active source. */
function refreshEnvironment() {
  const src = getSource();
  const scene = useSceneStore.getState();
  const people = new Map<number, number>();
  for (const [key, ids] of src.presence()) {
    const room = scene.roomsById.get(Number(key));
    if (room) people.set(room.building_id, (people.get(room.building_id) ?? 0) + ids.length);
  }
  environment.occupancy.clear();
  for (const b of scene.buildings) {
    const capacity = b.rooms.reduce((n, r) => n + (r.type === 'corridor' ? 0 : r.capacity), 0);
    environment.occupancy.set(b.id, capacity ? Math.min(1, (people.get(b.id) ?? 0) / capacity) : 0);
  }
  environment.alarmBuildings.clear();
  for (const s of scene.sensors) {
    if (s.building_id !== null && src.sensor(s.id)?.status === 'alarm') {
      environment.alarmBuildings.add(s.building_id);
    }
  }
}

/**
 * Lights driven by the simulation clock (LIVE or history): sun position, colour and
 * intensity, sky and fog colour; night factor for windows and street lamps.
 */
export function DayNight({ width, height }: { width: number; height: number }) {
  const sun = useRef<DirectionalLight>(null);
  const hemi = useRef<HemisphereLight>(null);
  const ambient = useRef<AmbientLight>(null);
  const target = useMemo(() => new Object3D(), []);
  const lastRefresh = useRef(0);
  const cx = width / 2;
  const cz = -height / 2;
  const half = Math.max(width, height) * 0.75;

  useLayoutEffect(() => {
    if (sun.current) sun.current.target = target;
  }, [target]);

  useFrame((state) => {
    const now = getSource().now();
    const override = useUiStore.getState().hourOverride;
    const l = lighting(override ?? (now ? hourOf(now) : 12));
    environment.night = 1 - l.daylight;

    const day = l.daylight > 0.02;
    const el = day ? Math.max(l.sunElevation, 0.25) : MOON_ELEVATION;
    const az = day ? l.sunAzimuth : MOON_AZIMUTH;
    if (sun.current) {
      // Domain azimuth: x = cos, y(north) = sin -> three.js z = -sin.
      sun.current.position.set(
        cx + SUN_DISTANCE * Math.cos(el) * Math.cos(az),
        SUN_DISTANCE * Math.sin(el),
        cz - SUN_DISTANCE * Math.cos(el) * Math.sin(az),
      );
      sun.current.intensity = 0.35 + 1.45 * l.daylight;
      sun.current.castShadow = useUiStore.getState().shadowsEnabled;
      sun.current.color.copy(sunColor(l, SUN));
    }
    if (hemi.current) hemi.current.intensity = 0.3 + 0.65 * l.daylight;
    if (ambient.current) ambient.current.intensity = 0.08 + 0.1 * l.daylight;
    skyColor(l.daylight, SKY);
    if (state.scene.background instanceof Color) state.scene.background.copy(SKY);
    if (state.scene.fog) (state.scene.fog as Fog).color.copy(SKY);

    const t = performance.now();
    if (t - lastRefresh.current > REFRESH_MS) {
      lastRefresh.current = t;
      refreshEnvironment();
    }
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={['#a9bcd8', '#1a1f28', 0.9]} />
      <ambientLight ref={ambient} intensity={0.15} />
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
