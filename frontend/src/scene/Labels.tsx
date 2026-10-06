import { IconAlertTriangle, IconUser } from '@tabler/icons-react';
import { useMemo } from 'react';
import type { BuildingDTO } from '../api/sceneTypes';
import { centroid } from '../lib/polygon';
import { useSceneStore } from '../store/scene';
import { type BuildingStatus, buildingStatuses } from '../store/selectors';
import { useSourceVersion } from '../store/source';
import { useUiStore } from '../store/ui';
import { sensorStatusColors } from '../theme';
import classes from './labels.module.css';
import { useScreenAnchor } from './screenLabels';

const LABEL_GAP = 4;

function BuildingLabel({ building, status }: { building: BuildingDTO; status?: BuildingStatus }) {
  const [x, y] = useMemo(() => centroid(building.footprint), [building.footprint]);
  const { ref } = useScreenAnchor(x, building.floors * building.floor_height + LABEL_GAP, -y);
  return (
    <div ref={ref} className={classes.label}>
      {status && (
        <span
          className={classes.dot}
          style={{ background: sensorStatusColors[status.worst] }}
          title="Худший статус датчиков"
        />
      )}
      <span className={classes.code}>{building.code}</span>
      <span className={classes.name}>{building.name}</span>
      {status && status.people > 0 && (
        <span className={classes.badgePeople}>
          <IconUser size={11} />
          {status.people}
        </span>
      )}
      {status && status.alarms > 0 && (
        <span className={classes.badgeAlarm}>
          <IconAlertTriangle size={11} />
          {status.alarms}
        </span>
      )}
    </div>
  );
}

/**
 * Building labels with live badges: worst sensor status, people inside and alarm count.
 * DOM overlay (render outside the Canvas); refreshed at most once per second.
 */
export function Labels() {
  const buildings = useSceneStore((s) => s.buildings);
  const sensorsByBuilding = useSceneStore((s) => s.sensorsByBuilding);
  const roomsById = useSceneStore((s) => s.roomsById);
  const focused = useUiStore((s) => s.focusedBuildingId);
  // Re-rendered at most once per second by live updates; cheap to recompute.
  const { source } = useSourceVersion(1000);
  const statuses = buildingStatuses(source, { buildings, sensorsByBuilding, roomsById });

  // Building mode shows room labels instead.
  if (focused !== null) return null;
  return (
    <>
      {buildings.map((b) => (
        <BuildingLabel key={b.id} building={b} status={statuses.get(b.id)} />
      ))}
    </>
  );
}
