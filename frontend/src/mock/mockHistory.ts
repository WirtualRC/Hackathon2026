// Dev-only stand-in for GET /api/history/frames and GET /api/incidents, built from the
// mock engine's message log (A-09 format).
import type { HistoryChunk, HistoryEvent } from '../api/historyTypes';
import type { IncidentDTO, TickMessage } from '../api/wsTypes';
import {
  applyAccess,
  applyIncident,
  applySnapshot,
  applyTick,
  createLiveData,
} from '../store/liveState';
import type { PresenceWorld } from '../store/presence';
import { floorKey, indexScene } from '../store/scene';
import { getFixtureWorld } from './fixtureScene';
import { getMockEngine } from './mockEngine';

const LATENCY_MS = 150;

let world: PresenceWorld | null = null;

function presenceWorld(): PresenceWorld {
  if (!world) {
    const idx = indexScene(getFixtureWorld().scene);
    world = {
      readerRole: (id) => idx.readerRoles.get(id),
      corridorOf: (b, f) => idx.corridorByBuildingFloor.get(floorKey(b, f)),
      roomFloor: (r) => idx.roomsById.get(r)?.floor,
    };
  }
  return world;
}

/** Builds a chunk exactly like the backend would: state at `from`, then frames and events. */
export function buildHistoryChunk(from: number, to: number, step: number): HistoryChunk {
  const engine = getMockEngine();
  const kf = [...engine.keyframes].reverse().find((k) => k.ts <= from) ?? engine.keyframes[0];
  const d = createLiveData();
  if (kf) {
    applySnapshot(d, kf.snapshot);
    for (const { ts, msg } of engine.log) {
      if (ts <= kf.ts) continue;
      if (ts >= from) break;
      if (msg.type === 'tick') applyTick(d, msg);
      else if (msg.type === 'access') applyAccess(d, msg.event, presenceWorld());
      else if (msg.type === 'incident') applyIncident(d, msg.action, msg.incident);
    }
  }

  const frames: TickMessage[] = [];
  const events: HistoryEvent[] = [];
  let lastBucket = -Infinity;
  for (const { ts, msg } of engine.log) {
    if (ts < from) continue;
    if (ts > to) break;
    if (msg.type === 'tick') {
      // Thin out to one frame per `step` bucket.
      const bucket = Math.floor(ts / step);
      if (bucket === lastBucket) continue;
      lastBucket = bucket;
      frames.push(msg);
    } else if (msg.type === 'access' || msg.type === 'checkpoint' || msg.type === 'incident') {
      events.push(msg);
    }
  }

  return {
    from,
    to,
    step,
    initial: {
      sensors: [...d.sensors.values()],
      presence: Object.fromEntries(d.presence),
      incidents: [...d.incidents.values()],
    },
    frames,
    events,
  };
}

export async function mockHistoryChunk(
  from: number,
  to: number,
  step: number,
): Promise<HistoryChunk> {
  await new Promise((r) => setTimeout(r, LATENCY_MS));
  return buildHistoryChunk(from, to, step);
}

export async function mockIncidentsInRange(from: number, to: number): Promise<IncidentDTO[]> {
  const byId = new Map<number, IncidentDTO>();
  for (const { msg } of getMockEngine().log) {
    if (msg.type !== 'incident') continue;
    const inc = msg.incident;
    if (inc.started_at >= from && inc.started_at <= to) byId.set(inc.id, inc);
  }
  return [...byId.values()];
}
