import { useSceneStore } from '../store/scene';
import { Building } from './Building';

export function Buildings() {
  const buildings = useSceneStore((s) => s.buildings);
  return (
    <group>
      {buildings.map((b) => (
        <Building key={b.id} building={b} />
      ))}
    </group>
  );
}
