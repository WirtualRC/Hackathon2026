import type { CameraControls } from '@react-three/drei';
import { Spherical, Vector3 } from 'three';
import { create } from 'zustand';
import { exposeDev } from '../lib/devGlobals';
import { DEFAULT_FLOOR_HEIGHT, floorElevation, toVec3 } from '../scene/coords';
import { objectFocus } from '../scene/objectFocus';
import { useSceneStore } from './scene';

export interface FlyToParams {
  x: number;
  y: number;
  floor?: number;
  floorHeight?: number;
  /** Camera distance to the target, metres. Default 120. */
  distance?: number;
  /** Rotation around the vertical axis (camera-controls convention). Default: keep current. */
  azimuth?: number;
  /** Angle from the vertical, radians. Default ~50° above the ground. */
  polar?: number;
}

export type LayerKey =
  | 'buildings'
  | 'labels'
  | 'roads'
  | 'zones'
  | 'sensors'
  | 'vehicles'
  | 'people'
  | 'tracks'
  | 'heatmap';

export const DEFAULT_LAYERS: Record<LayerKey, boolean> = {
  buildings: true,
  labels: true,
  roads: true,
  zones: true,
  sensors: true,
  vehicles: true,
  people: true,
  tracks: false,
  heatmap: false,
};

const LAYERS_KEY = 'dispatcher.layers';

// localStorage may be unavailable (private mode, blocked storage): layers then reset.
function loadLayers(): Record<LayerKey, boolean> {
  try {
    const raw = localStorage.getItem(LAYERS_KEY);
    if (raw)
      return { ...DEFAULT_LAYERS, ...(JSON.parse(raw) as Partial<Record<LayerKey, boolean>>) };
  } catch {
    // ignore
  }
  return { ...DEFAULT_LAYERS };
}

function saveLayers(layers: Record<LayerKey, boolean>): void {
  try {
    localStorage.setItem(LAYERS_KEY, JSON.stringify(layers));
  } catch {
    // ignore
  }
}

export type ObjectKind = 'building' | 'room' | 'vehicle' | 'sensor' | 'person';

export interface ObjectRef {
  kind: ObjectKind;
  id: number;
}

export const sameRef = (a: ObjectRef | null, b: ObjectRef | null): boolean =>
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

  selected: ObjectRef | null;
  select: (ref: ObjectRef | null) => void;
  clearSelection: () => void;
  /** Select an object (entering its building if needed) and fly the camera to it. */
  focusObject: (ref: ObjectRef) => void;

  /** Camera keeps the vehicle in the centre while set. */
  followVehicleId: number | null;
  setFollow: (id: number | null) => void;
  /** Vehicle whose recent track is drawn (C-14). */
  trackVehicleId: number | null;
  toggleTrack: (id: number) => void;

  /** Building mode: focused building and its visible floor. */
  focusedBuildingId: number | null;
  activeFloor: number;
  enterBuilding: (id: number) => void;
  exitBuilding: () => void;
  setFloor: (floor: number) => void;

  /** Scene layer visibility, persisted per browser. */
  layers: Record<LayerKey, boolean>;
  setLayer: (key: LayerKey, on: boolean) => void;

  /** Idle camera tour: auto-start after a minute without input (C-16). */
  tourEnabled: boolean;
  touring: boolean;
  /** Started from the toggle: mouse moves do not stop it, clicks and keys do. */
  tourManual: boolean;
  tourCaption: string | null;
  startTour: (manual?: boolean) => void;
  stopTour: () => void;
  setTourCaption: (caption: string | null) => void;
  /** Fly to new critical incidents (shared with the incident feed, B-13). */
  autoFocusCritical: boolean;
  setAutoFocusCritical: (on: boolean) => void;

  /** Forces the time of day for lighting (demo / dev `?hour=`), or null for sim time. */
  hourOverride: number | null;
  setHourOverride: (hour: number | null) => void;
  /** Post-processing (bloom); the performance monitor may switch it off. */
  effectsEnabled: boolean;
  setEffectsEnabled: (on: boolean) => void;
  /** Shadow maps; the performance monitor may switch them off after bloom. */
  shadowsEnabled: boolean;
  setShadowsEnabled: (on: boolean) => void;
  /** Called by the performance monitor on sustained low FPS: bloom off, then shadows. */
  degradeQuality: () => void;
  /** FPS / draw-call overlay (dev `?stats=1`). */
  showStats: boolean;
  setShowStats: (on: boolean) => void;

  controls: CameraControls | null;
  setControls: (controls: CameraControls | null) => void;
  flyTo: (params: FlyToParams) => void;
  flyToObject: (kind: ObjectKind, id: number) => void;
}

/** ~50° above the ground. */
const DEFAULT_POLAR = 0.7;
const target = new Vector3();
const offset = new Vector3();
const spherical = new Spherical();
let pendingFly: FlyToParams | null = null;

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

  selected: null,
  select: (ref) => {
    if (sameRef(get().selected, ref)) return;
    const follow = get().followVehicleId;
    set({
      selected: ref,
      // Following stops when another object gets selected.
      followVehicleId: ref?.kind === 'vehicle' && ref.id === follow ? follow : null,
    });
  },
  clearSelection: () => set({ selected: null, followVehicleId: null }),
  focusObject: (ref) => {
    const scene = useSceneStore.getState();
    // Objects inside a building need building mode on their floor.
    let buildingId: number | null = null;
    let floor = 1;
    if (ref.kind === 'room') {
      const r = scene.roomsById.get(ref.id);
      if (r) {
        buildingId = r.building_id;
        floor = r.floor;
      }
    } else if (ref.kind === 'sensor') {
      const s = scene.sensorsById.get(ref.id);
      const outdoor = s?.type === 'lpr_camera' || s?.type === 'dock_gate';
      if (s && s.building_id !== null && !outdoor) {
        buildingId = s.building_id;
        floor = Math.max(s.floor, 1);
      }
    }
    if (buildingId !== null) set({ focusedBuildingId: buildingId, activeFloor: floor });
    get().select(ref);
    get().flyToObject(ref.kind, ref.id);
  },

  followVehicleId: null,
  setFollow: (id) => set({ followVehicleId: id }),
  trackVehicleId: null,
  toggleTrack: (id) => set((s) => ({ trackVehicleId: s.trackVehicleId === id ? null : id })),

  focusedBuildingId: null,
  activeFloor: 1,
  enterBuilding: (id) => {
    set({
      focusedBuildingId: id,
      activeFloor: 1,
      selected: { kind: 'building', id },
      followVehicleId: null,
    });
    const f = objectFocus('building', id);
    if (f) get().flyTo({ x: f.x, y: f.y, distance: f.distance * 0.9, polar: DEFAULT_POLAR });
  },
  exitBuilding: () => {
    const id = get().focusedBuildingId;
    if (id === null) return;
    set({ focusedBuildingId: null, activeFloor: 1, selected: { kind: 'building', id } });
    const f = objectFocus('building', id);
    if (f) get().flyTo({ x: f.x, y: f.y, distance: f.distance * 1.6, polar: 0.9 });
  },
  setFloor: (floor) => {
    set({ activeFloor: floor });
    // Keep the orbit centre on the floor being shown.
    const controls = get().controls;
    const id = get().focusedBuildingId;
    const b = id !== null ? useSceneStore.getState().buildingsById.get(id) : undefined;
    if (controls && b) {
      controls.getTarget(target);
      void controls.moveTo(target.x, floorElevation(floor, b.floor_height), target.z, true);
    }
  },

  layers: typeof window === 'undefined' ? { ...DEFAULT_LAYERS } : loadLayers(),
  setLayer: (key, on) => {
    const layers = { ...get().layers, [key]: on };
    saveLayers(layers);
    set({ layers });
  },

  tourEnabled: true,
  touring: false,
  tourManual: false,
  tourCaption: null,
  startTour: (manual = false) =>
    set({ touring: true, tourManual: manual, selected: null, followVehicleId: null }),
  stopTour: () => {
    if (!get().touring) return;
    set({ touring: false, tourCaption: null, followVehicleId: null });
  },
  setTourCaption: (tourCaption) => set({ tourCaption }),
  autoFocusCritical: true,
  setAutoFocusCritical: (autoFocusCritical) => set({ autoFocusCritical }),

  hourOverride: null,
  setHourOverride: (hourOverride) => set({ hourOverride }),
  effectsEnabled: true,
  setEffectsEnabled: (effectsEnabled) => set({ effectsEnabled }),
  shadowsEnabled: true,
  setShadowsEnabled: (shadowsEnabled) => set({ shadowsEnabled }),
  degradeQuality: () => {
    if (get().effectsEnabled) set({ effectsEnabled: false });
    else if (get().shadowsEnabled) set({ shadowsEnabled: false });
  },
  showStats: false,
  setShowStats: (showStats) => set({ showStats }),

  controls: null,
  setControls: (controls) => {
    set({ controls });
    if (controls && pendingFly) {
      const params = pendingFly;
      pendingFly = null;
      get().flyTo(params);
    }
  },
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
    if (!controls) {
      // The Canvas tree mounts after page effects: replay once the camera registers.
      pendingFly = { x, y, floor, floorHeight, distance, azimuth, polar };
      return;
    }
    toVec3(x, y, floor, floorHeight, target);
    spherical.set(distance, polar ?? DEFAULT_POLAR, azimuth ?? controls.azimuthAngle);
    offset.setFromSpherical(spherical).add(target);
    void controls.setLookAt(offset.x, offset.y, offset.z, target.x, target.y, target.z, true);
  },
  flyToObject: (kind, id) => {
    const f = objectFocus(kind, id);
    if (f) get().flyTo(f);
  },
}));

exposeDev('__ui', useUiStore);
