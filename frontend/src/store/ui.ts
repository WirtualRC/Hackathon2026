import type { CameraControls } from '@react-three/drei';
import { Spherical, Vector3 } from 'three';
import { create } from 'zustand';
import { DEFAULT_FLOOR_HEIGHT, toVec3 } from '../scene/coords';

export interface FlyToParams {
  x: number;
  y: number;
  floor?: number;
  floorHeight?: number;
  /** Camera distance to the target, metres. Default 120. */
  distance?: number;
  /** Rotation around the vertical axis (camera-controls convention). Default: keep current. */
  azimuth?: number;
  /** Angle from the vertical, radians. Default ~50° from the ground. */
  polar?: number;
}

interface UiState {
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;

  controls: CameraControls | null;
  setControls: (controls: CameraControls | null) => void;
  flyTo: (params: FlyToParams) => void;
}

const DEFAULT_POLAR = 0.7;
const target = new Vector3();
const offset = new Vector3();
const spherical = new Spherical();

export const useUiStore = create<UiState>()((set, get) => ({
  leftCollapsed: false,
  rightCollapsed: false,
  toggleLeft: () => set((s) => ({ leftCollapsed: !s.leftCollapsed })),
  toggleRight: () => set((s) => ({ rightCollapsed: !s.rightCollapsed })),

  controls: null,
  setControls: (controls) => set({ controls }),
  flyTo: ({
    x,
    y,
    floor = 0,
    floorHeight = DEFAULT_FLOOR_HEIGHT,
    distance = 120,
    azimuth,
    polar,
  }) => {
    const controls = get().controls;
    if (!controls) return;
    toVec3(x, y, floor, floorHeight, target);
    spherical.set(distance, polar ?? DEFAULT_POLAR, azimuth ?? controls.azimuthAngle);
    offset.setFromSpherical(spherical).add(target);
    void controls.setLookAt(offset.x, offset.y, offset.z, target.x, target.y, target.z, true);
  },
}));

if (import.meta.env.DEV) {
  (window as unknown as { __ui: typeof useUiStore }).__ui = useUiStore;
}
