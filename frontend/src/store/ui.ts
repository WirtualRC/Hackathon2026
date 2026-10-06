import type { CameraControls } from '@react-three/drei';
import { Spherical, Vector3 } from 'three';
import { create } from 'zustand';
import { DEFAULT_FLOOR_HEIGHT, toVec3 } from '../scene/coords';
import { exposeDev } from '../lib/devGlobals';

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

export type ObjectKind = 'building' | 'room' | 'vehicle' | 'sensor' | 'person';

export interface ObjectRef {
  kind: ObjectKind;
  id: number;
}

const sameRef = (a: ObjectRef | null, b: ObjectRef | null) =>
  a === b || (a !== null && b !== null && a.kind === b.kind && a.id === b.id);

interface UiState {
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;

  hovered: ObjectRef | null;
  setHovered: (ref: ObjectRef) => void;
  /** Clears hover only if it still points at `ref` (pointer-out races pointer-over). */
  clearHovered: (ref: ObjectRef) => void;

  /** Building mode (C-09): focused building and its visible floor. */
  focusedBuildingId: number | null;
  activeFloor: number;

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

  hovered: null,
  setHovered: (ref) => {
    if (!sameRef(get().hovered, ref)) set({ hovered: ref });
  },
  clearHovered: (ref) => {
    if (sameRef(get().hovered, ref)) set({ hovered: null });
  },

  focusedBuildingId: null,
  activeFloor: 1,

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

exposeDev('__ui', useUiStore);
