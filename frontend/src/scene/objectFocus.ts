import { bbox, centroid } from '../lib/polygon';
import { useSceneStore } from '../store/scene';
import { getSource } from '../store/source';
import { createPose, RENDER_DELAY_REAL_MS, samplePose } from './interpolation';

export interface FocusPoint {
  x: number;
  y: number;
  floor: number;
  floorHeight?: number;
  distance: number;
}

export type FocusKind = 'building' | 'room' | 'vehicle' | 'sensor' | 'person';

const pose = createPose();

/** Rendered (interpolated) position of a vehicle right now, or undefined. */
export function vehiclePoseNow(id: number) {
  const src = getSource();
  const ok = samplePose(src.vehicleBuffer(id), src.now() - RENDER_DELAY_REAL_MS * src.rate(), pose);
  return ok ? pose : undefined;
}

/** Where the camera should look for an object, from the scene index and live data. */
export function objectFocus(kind: FocusKind, id: number): FocusPoint | undefined {
  const scene = useSceneStore.getState();
  switch (kind) {
    case 'building': {
      const b = scene.buildingsById.get(id);
      if (!b) return undefined;
      const [x, y] = centroid(b.footprint);
      const box = bbox(b.footprint);
      const size = Math.max(box.maxX - box.minX, box.maxY - box.minY, b.floors * b.floor_height);
      return { x, y, floor: 0, distance: Math.max(60, size * 1.6) };
    }
    case 'room': {
      const r = scene.roomsById.get(id);
      if (!r) return undefined;
      const b = scene.buildingsById.get(r.building_id);
      const [x, y] = centroid(r.polygon);
      const box = bbox(r.polygon);
      return {
        x,
        y,
        floor: r.floor,
        floorHeight: b?.floor_height,
        distance: Math.max(30, Math.max(box.maxX - box.minX, box.maxY - box.minY) * 2),
      };
    }
    case 'sensor': {
      const s = scene.sensorsById.get(id);
      if (!s) return undefined;
      const b = s.building_id !== null ? scene.buildingsById.get(s.building_id) : undefined;
      return { x: s.x, y: s.y, floor: s.floor, floorHeight: b?.floor_height, distance: 45 };
    }
    case 'vehicle': {
      const p = vehiclePoseNow(id);
      return p ? { x: p.x, y: p.y, floor: p.floor, distance: 50 } : undefined;
    }
    case 'person': {
      const key = getSource().employeeLocation(id);
      const room = key ? scene.roomsById.get(Number(key)) : undefined;
      return room ? objectFocus('room', room.id) : undefined;
    }
  }
}
