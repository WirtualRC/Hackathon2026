import { CylinderGeometry, MeshStandardMaterial } from 'three';
import type { VehicleStatus, VehicleType } from '../api/wsTypes';

/** Roof height for the status beacon. */
export const BEACON_HEIGHT: Record<VehicleType, number> = {
  truck: 4.25,
  forklift: 2.45,
  electrocar: 2.2,
  car: 1.8,
};

/** X offset of the beacon (above the cab for trucks). */
export const BEACON_X: Record<VehicleType, number> = {
  truck: 3.8,
  forklift: -0.2,
  electrocar: 0,
  car: -0.3,
};

const beacon = (color: string) =>
  new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.5, roughness: 0.4 });

export const BEACON_MATERIALS: Record<VehicleStatus, MeshStandardMaterial> = {
  moving: beacon('#40c057'),
  idle: beacon('#fab005'),
  loading: beacon('#339af0'),
  offline: beacon('#868e96'),
};

export const BEACON_GEOMETRY = new CylinderGeometry(0.25, 0.3, 0.35, 10);
