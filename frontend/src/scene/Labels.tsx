import { useMemo } from 'react';
import type { BuildingDTO } from '../api/sceneTypes';
import { centroid } from '../lib/polygon';
import { useSceneStore } from '../store/scene';
import classes from './labels.module.css';
import { useScreenAnchor } from './screenLabels';

const LABEL_GAP = 4;

function BuildingLabel({ building }: { building: BuildingDTO }) {
  const [x, y] = useMemo(() => centroid(building.footprint), [building.footprint]);
  const { ref } = useScreenAnchor(x, building.floors * building.floor_height + LABEL_GAP, -y);
  return (
    <div ref={ref} className={classes.label}>
      <span className={classes.code}>{building.code}</span>
      <span className={classes.name}>{building.name}</span>
    </div>
  );
}

/** Building names above roofs (DOM overlay, local Inter font). Render outside the Canvas. */
export function Labels() {
  const buildings = useSceneStore((s) => s.buildings);
  return (
    <>
      {buildings.map((b) => (
        <BuildingLabel key={b.id} building={b} />
      ))}
    </>
  );
}
