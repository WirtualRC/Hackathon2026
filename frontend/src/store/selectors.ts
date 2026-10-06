// Pure derivations from a DataSource and the scene index. Work the same in LIVE and history.
import type { SensorStatus } from '../api/wsTypes';
import { worstStatus } from '../lib/format';
import type { SceneIndex } from './scene';
import type { DataSource } from './source';

export interface BuildingStatus {
  worst: SensorStatus;
  alarms: number;
  warnings: number;
  offline: number;
  people: number;
}

/** Per building: worst sensor status, problem counts and people inside. */
export function buildingStatuses(
  source: DataSource,
  scene: Pick<SceneIndex, 'buildings' | 'sensorsByBuilding' | 'roomsById'>,
): Map<number, BuildingStatus> {
  const result = new Map<number, BuildingStatus>();
  for (const b of scene.buildings) {
    const st: BuildingStatus = { worst: 'ok', alarms: 0, warnings: 0, offline: 0, people: 0 };
    for (const s of scene.sensorsByBuilding.get(b.id) ?? []) {
      const status = source.sensor(s.id)?.status;
      if (!status) continue;
      st.worst = worstStatus(st.worst, status);
      if (status === 'alarm') st.alarms++;
      else if (status === 'warning') st.warnings++;
      else if (status === 'offline') st.offline++;
    }
    result.set(b.id, st);
  }
  for (const [key, ids] of source.presence()) {
    const room = scene.roomsById.get(Number(key));
    if (!room) continue;
    const st = result.get(room.building_id);
    if (st) st.people += ids.length;
  }
  return result;
}
