// Pure, mutable-in-place live data and the reducers that apply WS messages to it.
// Shared by the live store (live.ts) and history playback (replay.ts).
import { RingBuffer } from '../lib/ringBuffer';
import type {
  AccessEvent,
  CheckpointEvent,
  IncidentAction,
  IncidentDTO,
  SensorState,
  SnapshotMessage,
  TickMessage,
  VehicleState,
} from '../api/wsTypes';
import { nextLocation, type LocationKey, type PresenceWorld } from './presence';

export const VEHICLE_BUFFER_SIZE = 4;
export const EVENTS_CAPACITY = 200;
/** Track points per vehicle (~15 min at 1 Hz). */
export const TRACK_CAPACITY = 900;
/** Skip track points closer than this to the previous one (parked vehicles). */
const TRACK_MIN_STEP = 0.5;

/** [ts, x, y, floor] */
export type TrackPoint = [number, number, number, number];

/** ~15 min at 1 Hz, for card and KPI sparklines. */
export const SENSOR_HISTORY_SIZE = 900;

export interface VehicleSample {
  ts: number;
  state: VehicleState;
}

export type FeedEvent =
  | { kind: 'access'; ts: number; event: AccessEvent }
  | { kind: 'checkpoint'; ts: number; event: CheckpointEvent }
  | { kind: 'incident'; ts: number; action: IncidentAction; incident: IncidentDTO };

export interface LiveData {
  ts: number;
  vehicleBuffers: Map<number, VehicleSample[]>;
  /** Recent positions per vehicle for track lines. */
  tracks: Map<number, RingBuffer<TrackPoint>>;
  sensors: Map<number, SensorState>;
  /** Sensor value history for sparklines: [ts, value] pairs. */
  sensorHistory: Map<number, RingBuffer<[number, number]>>;
  presence: Map<string, number[]>;
  /** Reverse index of presence: employee -> location key. */
  employeeRoom: Map<number, string>;
  /** Open incidents only. */
  incidents: Map<number, IncidentDTO>;
  events: RingBuffer<FeedEvent>;
}

export function createLiveData(): LiveData {
  return {
    ts: 0,
    vehicleBuffers: new Map(),
    tracks: new Map(),
    sensors: new Map(),
    sensorHistory: new Map(),
    presence: new Map(),
    employeeRoom: new Map(),
    incidents: new Map(),
    events: new RingBuffer(EVENTS_CAPACITY),
  };
}

export function pushVehicleSample(d: LiveData, ts: number, state: VehicleState): void {
  let buf = d.vehicleBuffers.get(state.id);
  if (!buf) {
    buf = [];
    d.vehicleBuffers.set(state.id, buf);
  }
  const last = buf[buf.length - 1];
  if (last && last.ts >= ts) {
    // Same or older timestamp: replace instead of breaking the ordering.
    if (last.ts === ts) last.state = state;
    return;
  }
  buf.push({ ts, state });
  if (buf.length > VEHICLE_BUFFER_SIZE) buf.shift();

  let track = d.tracks.get(state.id);
  if (!track) {
    track = new RingBuffer(TRACK_CAPACITY);
    d.tracks.set(state.id, track);
  }
  const prev = track.last();
  if (
    !prev ||
    prev[3] !== state.floor ||
    Math.hypot(state.x - prev[1], state.y - prev[2]) >= TRACK_MIN_STEP
  ) {
    track.push([ts, state.x, state.y, state.floor]);
  }
}

/** Track points of a vehicle since `sinceTs`, oldest first. */
export function trackSince(d: LiveData, id: number, sinceTs: number): TrackPoint[] {
  return (d.tracks.get(id)?.toArray() ?? []).filter((p) => p[0] >= sinceTs);
}

export function setSensor(d: LiveData, ts: number, s: SensorState): void {
  d.sensors.set(s.id, s);
  if (s.value === null) return;
  let h = d.sensorHistory.get(s.id);
  if (!h) {
    h = new RingBuffer(SENSOR_HISTORY_SIZE);
    d.sensorHistory.set(s.id, h);
  }
  h.push([ts, s.value]);
}

export function setPresence(d: LiveData, presence: Record<string, number[]>): void {
  d.presence.clear();
  d.employeeRoom.clear();
  for (const [key, ids] of Object.entries(presence)) {
    d.presence.set(key, [...ids]);
    for (const id of ids) d.employeeRoom.set(id, key);
  }
}

export function setIncidents(d: LiveData, incidents: IncidentDTO[]): void {
  d.incidents.clear();
  for (const inc of incidents) if (inc.status !== 'resolved') d.incidents.set(inc.id, inc);
}

export function applySnapshot(d: LiveData, msg: SnapshotMessage): void {
  d.ts = msg.ts;
  d.vehicleBuffers.clear();
  d.tracks.clear();
  d.sensors.clear();
  d.sensorHistory.clear();
  d.events.clear();
  for (const v of msg.vehicles) pushVehicleSample(d, msg.ts, v);
  for (const s of msg.sensors) setSensor(d, msg.ts, s);
  setPresence(d, msg.presence);
  setIncidents(d, msg.incidents);
}

export function applyTick(d: LiveData, msg: TickMessage): void {
  d.ts = Math.max(d.ts, msg.ts);
  for (const v of msg.vehicles) pushVehicleSample(d, msg.ts, v);
  for (const s of msg.sensors) setSensor(d, msg.ts, s);
}

/** Moves the employee between presence lists; returns true if the location changed. */
export function movePerson(d: LiveData, employeeId: number, to: LocationKey): boolean {
  const from = d.employeeRoom.get(employeeId) ?? null;
  if (from === to) return false;
  if (from !== null) {
    const list = d.presence.get(from);
    if (list) {
      const i = list.indexOf(employeeId);
      if (i >= 0) list.splice(i, 1);
    }
    d.employeeRoom.delete(employeeId);
  }
  if (to !== null) {
    const list = d.presence.get(to);
    if (list) list.push(employeeId);
    else d.presence.set(to, [employeeId]);
    d.employeeRoom.set(employeeId, to);
  }
  return true;
}

export function applyAccess(d: LiveData, ev: AccessEvent, world: PresenceWorld): void {
  d.ts = Math.max(d.ts, ev.ts);
  d.events.push({ kind: 'access', ts: ev.ts, event: ev });
  const role = world.readerRole(ev.sensor_id);
  if (!role) return;
  const current = d.employeeRoom.get(ev.employee_id) ?? null;
  movePerson(d, ev.employee_id, nextLocation(current, ev, role, world));
}

export function applyCheckpoint(d: LiveData, ev: CheckpointEvent): void {
  d.ts = Math.max(d.ts, ev.ts);
  d.events.push({ kind: 'checkpoint', ts: ev.ts, event: ev });
}

/** When an incident message happened: start, or its latest status change. */
export function incidentEventTs(
  action: IncidentAction,
  inc: IncidentDTO,
  fallback: number,
): number {
  return action === 'created'
    ? inc.started_at
    : (inc.resolved_at ?? inc.acknowledged_at ?? fallback);
}

export function applyIncident(d: LiveData, action: IncidentAction, inc: IncidentDTO): void {
  const ts = incidentEventTs(action, inc, d.ts);
  d.events.push({ kind: 'incident', ts, action, incident: inc });
  if (inc.status === 'resolved') d.incidents.delete(inc.id);
  else d.incidents.set(inc.id, inc);
}
