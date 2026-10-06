import { useSceneStore } from '../store/scene';
import { Vehicle } from './Vehicle';

/** ~20 vehicles: one component each, no instancing needed. */
export function Vehicles() {
  const vehicles = useSceneStore((s) => s.vehicles);
  return (
    <group>
      {vehicles.map((v) => (
        <Vehicle key={v.id} dto={v} />
      ))}
    </group>
  );
}
