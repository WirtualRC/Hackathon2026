import { useEffect, useMemo } from 'react';
import type { BuildingDTO } from '../api/sceneTypes';
import { useSceneStore } from '../store/scene';
import { useUiStore } from '../store/ui';
import { buildingTypeColors } from '../theme';
import { Building } from './Building';
import { BuildingInterior } from './BuildingInterior';
import { extrudePolygon } from './geometry';

/** Non-focused building in building mode: faint, not clickable. */
function GhostBuilding({ building }: { building: BuildingDTO }) {
  const geometry = useMemo(
    () => extrudePolygon(building.footprint, building.floors * building.floor_height),
    [building],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} raycast={() => null}>
      <meshStandardMaterial
        color={building.color || buildingTypeColors[building.type]}
        transparent
        opacity={0.12}
        depthWrite={false}
      />
    </mesh>
  );
}

export function Buildings() {
  const buildings = useSceneStore((s) => s.buildings);
  const focused = useUiStore((s) => s.focusedBuildingId);
  const visible = useUiStore((s) => s.layers.buildings);
  // The buildings layer hides the overview blocks; building mode always shows its interior.
  if (!visible && focused === null) return null;
  return (
    <group>
      {buildings.map((b) =>
        focused === null ? (
          <Building key={b.id} building={b} />
        ) : b.id === focused ? (
          <BuildingInterior key={b.id} building={b} />
        ) : (
          <GhostBuilding key={b.id} building={b} />
        ),
      )}
    </group>
  );
}
