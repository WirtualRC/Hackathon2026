// Pure derivations from a DataSource and the scene index. Work the same in LIVE and history.
import type { BuildingDTO } from '../api/sceneTypes';
import type { IncidentSeverity, SensorStatus, VehicleStatus } from '../api/wsTypes';
import { OUTDOOR_KEY } from '../api/wsTypes';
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

export interface PeopleCounts {
  total: number;
  outdoor: number;
  inBuildings: number;
}

export function peopleCounts(source: DataSource): PeopleCounts {
  let total = 0;
  let outdoor = 0;
  for (const [key, ids] of source.presence()) {
    total += ids.length;
    if (key === OUTDOOR_KEY) outdoor += ids.length;
  }
  return { total, outdoor, inBuildings: total - outdoor };
}

export function vehicleStatusCounts(
  source: DataSource,
  vehicleIds: Iterable<number>,
): Record<VehicleStatus, number> {
  const counts: Record<VehicleStatus, number> = { moving: 0, idle: 0, loading: 0, offline: 0 };
  for (const id of vehicleIds) {
    const buf = source.vehicleBuffer(id);
    const st = buf?.[buf.length - 1]?.state.status ?? 'offline';
    counts[st]++;
  }
  return counts;
}

export interface WarehouseFill {
  building: BuildingDTO;
  /** Mean of the building's storage_fill sensors, %; null when none report. */
  fill: number | null;
  status: SensorStatus;
}

export function storageFill(
  source: DataSource,
  scene: Pick<SceneIndex, 'buildings' | 'sensorsByBuilding'>,
): { average: number | null; warehouses: WarehouseFill[] } {
  const warehouses: WarehouseFill[] = [];
  let sum = 0;
  let n = 0;
  for (const b of scene.buildings) {
    if (b.type !== 'warehouse') continue;
    let bs = 0;
    let bn = 0;
    let status: SensorStatus = 'ok';
    for (const s of scene.sensorsByBuilding.get(b.id) ?? []) {
      if (s.type !== 'storage_fill') continue;
      const st = source.sensor(s.id);
      if (!st || st.status === 'offline' || st.value === null) continue;
      bs += st.value;
      bn++;
      status = worstStatus(status, st.status);
    }
    warehouses.push({ building: b, fill: bn ? bs / bn : null, status });
    sum += bs;
    n += bn;
  }
  return { average: n ? sum / n : null, warehouses };
}

export function incidentCounts(
  source: DataSource,
): Record<IncidentSeverity, number> & { total: number; unacknowledged: number } {
  const c = { info: 0, warning: 0, critical: 0, total: 0, unacknowledged: 0 };
  for (const inc of source.openIncidents()) {
    c[inc.severity]++;
    c.total++;
    if (inc.status === 'new') c.unacknowledged++;
  }
  return c;
}

/** Sum of energy meters, kW (offline meters skipped). */
export function totalPowerKw(source: DataSource, scene: Pick<SceneIndex, 'sensors'>): number {
  let kw = 0;
  for (const s of scene.sensors) {
    if (s.type !== 'energy_meter') continue;
    const st = source.sensor(s.id);
    if (st && st.status !== 'offline' && st.value !== null) kw += st.value;
  }
  return kw;
}

export function sensorStatusCounts(
  source: DataSource,
  scene: Pick<SceneIndex, 'sensors'>,
): Record<SensorStatus, number> {
  const c: Record<SensorStatus, number> = { ok: 0, warning: 0, alarm: 0, offline: 0 };
  for (const s of scene.sensors) c[source.sensor(s.id)?.status ?? 'offline']++;
  return c;
}

/**
 * Total power over the last `windowMs`, resampled every `stepMs` from the energy meters'
 * value histories (last known value of each meter at each step).
 */
export function powerSeries(
  source: DataSource,
  scene: Pick<SceneIndex, 'sensors'>,
  windowMs: number,
  stepMs: number,
): [number, number][] {
  const now = source.now();
  if (!now) return [];
  const histories = scene.sensors
    .filter((s) => s.type === 'energy_meter')
    .map((s) => source.sensorHistory(s.id)?.toArray() ?? []);
  const out: [number, number][] = [];
  const idx = histories.map(() => 0);
  for (let t = now - windowMs; t <= now; t += stepMs) {
    let sum = 0;
    let any = false;
    histories.forEach((h, i) => {
      while (idx[i] + 1 < h.length && h[idx[i] + 1][0] <= t) idx[i]++;
      if (h.length && h[idx[i]][0] <= t) {
        sum += h[idx[i]][1];
        any = true;
      }
    });
    if (any) out.push([t, sum]);
  }
  return out;
}

export interface TourStop {
  kind: 'building' | 'vehicle';
  id: number;
  /** Russian caption for the tour overlay. */
  reason: string;
}

/**
 * Candidate stops for the idle camera tour, most interesting first: buildings with an
 * alarm, the busiest building, trucks loading at docks, a moving vehicle.
 */
export function tourStops(
  source: DataSource,
  scene: Pick<SceneIndex, 'buildings' | 'sensorsByBuilding' | 'roomsById' | 'vehicles'>,
): TourStop[] {
  const stops: TourStop[] = [];
  const statuses = buildingStatuses(source, scene);
  for (const b of scene.buildings) {
    if (statuses.get(b.id)?.alarms)
      stops.push({ kind: 'building', id: b.id, reason: `Тревога: ${b.name}` });
  }
  const busiest = [...statuses.entries()].sort((a, b) => b[1].people - a[1].people)[0];
  if (busiest && busiest[1].people > 0) {
    const b = scene.buildings.find((x) => x.id === busiest[0])!;
    stops.push({ kind: 'building', id: b.id, reason: `Больше всего людей: ${b.name}` });
  }
  const last = (id: number) => {
    const buf = source.vehicleBuffer(id);
    return buf?.[buf.length - 1]?.state;
  };
  const loading = scene.vehicles.filter(
    (v) => v.type === 'truck' && last(v.id)?.status === 'loading',
  );
  for (const v of loading.slice(0, 2)) {
    stops.push({ kind: 'vehicle', id: v.id, reason: `Погрузка: ${v.code}` });
  }
  const moving = scene.vehicles.filter(
    (v) => last(v.id)?.status === 'moving' && (last(v.id)?.floor ?? 0) === 0,
  );
  if (moving.length) {
    const v = moving[Math.floor(source.now() / 20_000) % moving.length];
    stops.push({ kind: 'vehicle', id: v.id, reason: `В пути: ${v.code}` });
  }
  return stops;
}
