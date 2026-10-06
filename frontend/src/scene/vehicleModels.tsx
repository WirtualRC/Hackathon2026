import { MeshStandardMaterial } from 'three';
import type { VehicleType } from '../api/wsTypes';
import { vehicleGeometry } from './vehicleGeometry';

/** One shared material for all vehicle bodies; colours come from the geometry. */
const BODY = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });

/** Procedural vehicle facing +X: a single merged mesh (one draw call). */
export function VehicleModel({ type }: { type: VehicleType }) {
  return <mesh geometry={vehicleGeometry(type)} material={BODY} castShadow />;
}
