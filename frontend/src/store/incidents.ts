import type { IncidentDTO, IncidentType, UserRole } from '../api/wsTypes';
import type { SceneIndex } from './scene';

// Pure helpers for the incident feed and page (B-13, B-14).

const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 } as const;

/** Critical first, then newest first. */
export function sortIncidents(list: Iterable<IncidentDTO>): IncidentDTO[] {
  return [...list].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.started_at - a.started_at,
  );
}

/** Incident types the `security` role sees and handles (PLAN.md §3.8, backend enums.py). */
export const SECURITY_INCIDENT_TYPES: ReadonlySet<IncidentType> = new Set<IncidentType>([
  'unauthorized_access',
  'restricted_zone_entry',
  'unknown_vehicle',
  'smoke_detected',
  'fire',
]);

/** Whether the role works with this incident type (the backend checks it too). */
export function canHandleIncident(role: UserRole | undefined, type: IncidentType): boolean {
  if (role === undefined) return false;
  return role !== 'security' || SECURITY_INCIDENT_TYPES.has(type);
}

type PlaceScene = Pick<
  SceneIndex,
  'vehiclesById' | 'roomsById' | 'buildingsById' | 'sensorsById' | 'employeesById'
>;

/** Where it happened, in words: a vehicle, a room in a building, a building, a sensor. */
export function incidentPlace(inc: IncidentDTO, scene: PlaceScene): string {
  const parts: string[] = [];
  if (inc.vehicle_id !== null) {
    const v = scene.vehiclesById.get(inc.vehicle_id);
    parts.push(v ? `${v.code} · ${v.name}` : `Транспорт #${inc.vehicle_id}`);
  }
  const building = inc.building_id !== null ? scene.buildingsById.get(inc.building_id) : undefined;
  const room = inc.room_id !== null ? scene.roomsById.get(inc.room_id) : undefined;
  if (room) parts.push(building ? `${building.code} · ${room.name}` : room.name);
  else if (building) parts.push(`${building.code} · ${building.name}`);
  if (parts.length === 0 && inc.sensor_id !== null) {
    const s = scene.sensorsById.get(inc.sensor_id);
    if (s) parts.push(s.name);
  }
  if (inc.employee_id !== null) {
    const e = scene.employeesById.get(inc.employee_id);
    if (e) parts.push(e.full_name);
  }
  return parts.join(' · ') || 'Территория';
}

/** "только что", "5 мин назад", "2 ч 15 мин назад" — in simulation time. */
export function relativeTime(nowMs: number, ts: number): string {
  const minutes = Math.floor(Math.max(0, nowMs - ts) / 60_000);
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} ч ${rest} мин назад` : `${hours} ч назад`;
}

/**
 * Critical incidents that were not critical-and-new before. `seen` holds the ids already
 * announced and is updated in place; the first call (`seen` = null) announces nothing,
 * so opening the page with old criticals is silent.
 */
export function freshCriticals(
  seen: Set<number> | null,
  list: Iterable<IncidentDTO>,
): { fresh: IncidentDTO[]; seen: Set<number> } {
  const current = [...list].filter((i) => i.severity === 'critical' && i.status === 'new');
  if (seen === null) return { fresh: [], seen: new Set(current.map((i) => i.id)) };
  const fresh = current.filter((i) => !seen.has(i.id));
  for (const i of fresh) seen.add(i.id);
  return { fresh, seen };
}

export interface IncidentFilterValues {
  status?: readonly IncidentDTO['status'][];
  type?: readonly IncidentType[];
  severity?: readonly IncidentDTO['severity'][];
  /** started_at >= from, ms */
  from?: number;
  /** started_at < to, ms */
  to?: number;
}

/** Client-side twin of GET /api/incidents filters (dev mock, tests). */
export function filterIncidents(
  list: Iterable<IncidentDTO>,
  f: IncidentFilterValues,
): IncidentDTO[] {
  return [...list].filter(
    (i) =>
      (!f.status?.length || f.status.includes(i.status)) &&
      (!f.type?.length || f.type.includes(i.type)) &&
      (!f.severity?.length || f.severity.includes(i.severity)) &&
      (f.from === undefined || i.started_at >= f.from) &&
      (f.to === undefined || i.started_at < f.to),
  );
}

/** "45 с", "3 мин", "1 ч 5 мин". */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} с`;
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return `${minutes} мин`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} ч ${rest} мин` : `${Math.floor(minutes / 60)} ч`;
}

export interface TimelineStep {
  label: string;
  ts: number | null;
  /** Time since the previous step, e.g. "через 3 мин". */
  after: string | null;
}

/** Created -> acknowledged -> resolved, with the time each step took. */
export function incidentTimeline(inc: IncidentDTO): TimelineStep[] {
  const steps: TimelineStep[] = [{ label: 'Создан', ts: inc.started_at, after: null }];
  let prev = inc.started_at;
  if (inc.acknowledged_at !== null) {
    steps.push({
      label: 'Принят',
      ts: inc.acknowledged_at,
      after: `через ${formatDuration(inc.acknowledged_at - prev)}`,
    });
    prev = inc.acknowledged_at;
  } else if (inc.resolved_at === null) {
    steps.push({ label: 'Принят', ts: null, after: null });
  }
  steps.push(
    inc.resolved_at !== null
      ? {
          label: 'Закрыт',
          ts: inc.resolved_at,
          after: `через ${formatDuration(inc.resolved_at - prev)}`,
        }
      : { label: 'Закрыт', ts: null, after: null },
  );
  return steps;
}

const DETAIL_LABELS: Record<string, string> = {
  speed: 'Скорость, км/ч',
  limit: 'Лимит',
  value: 'Значение',
  min: 'Норма, от',
  max: 'Норма, до',
  humidity: 'Влажность, %',
  zone_name: 'Зона',
  zone: 'Код зоны',
  idle_s: 'Простой, с',
  energy_level: 'Заряд, %',
  max_percent: 'Предел, %',
  attempts: 'Попыток',
  card_id: 'Карта',
  room: 'Помещение',
  access_level: 'Уровень доступа',
  plate: 'Госномер',
  recognized: 'Номер распознан',
  direction: 'Направление',
  vehicle_id: 'Транспорт',
  sensor_type: 'Тип датчика',
  condition_active: 'Условие активно',
};

// Technical fields: timestamps of the rule engine, shown elsewhere or not useful.
const HIDDEN_DETAILS = new Set(['last_seen', 'cleared_at', 'last_attempt']);

function detailValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(1);
  if (value === 'in') return 'Въезд';
  if (value === 'out') return 'Выезд';
  return String(value);
}

/** `details` as [Russian label, value] rows for the incident card. */
export function detailRows(details: Record<string, unknown>): [string, string][] {
  return Object.entries(details)
    .filter(([key]) => !HIDDEN_DETAILS.has(key))
    .map(([key, value]) => [DETAIL_LABELS[key] ?? key, detailValue(value)]);
}
