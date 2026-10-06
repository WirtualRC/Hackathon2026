import { useMemo } from 'react';
import { formatSensorValue } from '../lib/format';
import { useSceneStore } from '../store/scene';
import { useSourceVersion } from '../store/source';
import { useUiStore } from '../store/ui';
import { sensorStatusColors } from '../theme';
import classes from './labels.module.css';
import { useScreenAnchor } from './screenLabels';
import { floorElevation } from './coords';
import { pointInRoom } from './peoplePlacement';
import { sensorMarkerPosition } from './sensorPlacement';

function SensorTooltip({ id }: { id: number }) {
  const dto = useSceneStore((s) => s.sensorsById.get(id));
  const building = useSceneStore((s) =>
    dto?.building_id != null ? s.buildingsById.get(dto.building_id) : undefined,
  );
  const vehiclesById = useSceneStore((s) => s.vehiclesById);
  const interior = useUiStore((s) => s.focusedBuildingId !== null);
  const pos = useMemo(
    () => (dto ? sensorMarkerPosition(dto, building, interior) : null),
    [dto, building, interior],
  );
  const { ref } = useScreenAnchor(pos?.x ?? 0, pos?.y ?? 0, pos?.z ?? 0, !pos, 'above');
  const { source } = useSourceVersion(250);
  if (!dto) return null;
  const state = source.sensor(id);
  return (
    <div ref={ref} className={classes.tooltip}>
      <div className={classes.tooltipTitle}>{dto.name}</div>
      <div
        className={classes.tooltipValue}
        style={{ color: sensorStatusColors[state?.status ?? 'offline'] }}
      >
        {formatSensorValue(dto.type, state, (vid) => vehiclesById.get(vid)?.code)}
      </div>
    </div>
  );
}

function PersonTooltip({ id }: { id: number }) {
  const employee = useSceneStore((s) => s.employeesById.get(id));
  const { source } = useSourceVersion(1000);
  const room = useSceneStore((s) => {
    const key = source.employeeLocation(id);
    return key ? s.roomsById.get(Number(key)) : undefined;
  });
  const building = useSceneStore((s) => (room ? s.buildingsById.get(room.building_id) : undefined));
  const pos = useMemo(() => {
    if (!room || !building) return null;
    const [x, y] = pointInRoom(id, room.id, room.polygon);
    return { x, y: floorElevation(room.floor, building.floor_height) + 1.9, z: -y };
  }, [id, room, building]);
  const { ref } = useScreenAnchor(pos?.x ?? 0, pos?.y ?? 0, pos?.z ?? 0, !pos, 'above');
  if (!employee) return null;
  return (
    <div ref={ref} className={classes.tooltip}>
      <div className={classes.tooltipValue}>{employee.full_name}</div>
      <div className={classes.tooltipTitle}>
        {employee.position} · {employee.department}
      </div>
    </div>
  );
}

/** Hover tooltip for scene objects (DOM overlay). */
export function SceneTooltip() {
  const hovered = useUiStore((s) => s.hovered);
  if (!hovered) return null;
  switch (hovered.kind) {
    case 'sensor':
      return <SensorTooltip key={hovered.id} id={hovered.id} />;
    case 'person':
      return <PersonTooltip key={hovered.id} id={hovered.id} />;
    default:
      return null;
  }
}
