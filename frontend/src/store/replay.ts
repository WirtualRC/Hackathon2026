import { create } from 'zustand';
import { fetchHistoryChunk } from '../api/history';
import type { HistoryChunk, HistoryEvent } from '../api/historyTypes';
import type { TickMessage } from '../api/wsTypes';
import { scenePresenceWorld, useLiveStore } from './live';
import {
  applyAccess,
  applyCheckpoint,
  applyIncident,
  applyTick,
  createLiveData,
  incidentEventTs,
  type LiveData,
  setIncidents,
  type TrackPoint,
  setPresence,
  setSensor,
  type VehicleSample,
} from './liveState';
import type { PresenceWorld } from './presence';
import { type DataSource, liveSource, useDataSource } from './source';

export const CHUNK_MS = 5 * 60_000;
const STEP_MS = 1000;
const MAX_CHUNKS = 3;
const PREFETCH_AT = 0.7;
/** Playback this close to LIVE switches back to LIVE. */
const LIVE_EDGE_MS = 2000;
export const REPLAY_SPEEDS = [1, 5, 20, 60] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

export const chunkStart = (ts: number): number => Math.floor(ts / CHUNK_MS) * CHUNK_MS;

export type HistoryLoader = (from: number, to: number, step: number) => Promise<HistoryChunk>;

interface ChunkEntry {
  start: number;
  chunk: HistoryChunk | null;
  promise: Promise<void>;
  /** Live time when fetched: a chunk ending later was cut short and may grow. */
  fetchedAt: number;
}

function eventTs(e: HistoryEvent, fallback: number): number {
  return e.type === 'incident' ? incidentEventTs(e.action, e.incident, fallback) : e.event.ts;
}

/** Index of the last frame with ts <= t, or -1. */
function lastFrameAtOrBefore(frames: readonly TickMessage[], t: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].ts <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/**
 * History playback state. The state at the cursor is the chunk's `initial` plus its frames
 * and events applied with the same reducers as live; going backwards rebuilds from
 * `initial`. Vehicles get a window of frames around the cursor (including the next ones),
 * so the regular interpolation works with zero render delay.
 */
export class ReplayEngine {
  cursor = 0;
  data: LiveData = createLiveData();
  vehicleWindow = new Map<number, VehicleSample[]>();
  version = 0;
  /** The cursor needs a chunk that is still loading. */
  waiting = false;
  error: string | null = null;
  onChange: () => void = () => {};

  private chunks = new Map<number, ChunkEntry>();
  private seeded = false;
  private pos = { chunk: 0, frame: 0, event: 0 };
  private appliedTs = -Infinity;
  private windowKey = '';
  private refreshing = false;
  private readonly world: PresenceWorld;
  private readonly loader: HistoryLoader;
  private readonly liveNow: () => number;

  constructor(world: PresenceWorld, loader: HistoryLoader, liveNow: () => number) {
    this.world = world;
    this.loader = loader;
    this.liveNow = liveNow;
  }

  /** Resolves when all in-flight chunk loads have settled (for tests). */
  async idle(): Promise<void> {
    while ([...this.chunks.values()].some((c) => !c.chunk)) {
      await Promise.all([...this.chunks.values()].map((c) => c.promise));
    }
  }

  loadedChunks(): number[] {
    return [...this.chunks.values()].filter((c) => c.chunk).map((c) => c.start);
  }

  /** Jump anywhere: rebuild from the chunk containing `ts`. */
  seek(ts: number): void {
    this.cursor = ts;
    const entry = this.ensure(chunkStart(ts));
    if (!entry.chunk) {
      this.seeded = false;
      this.waiting = true;
      this.onChange();
      return;
    }
    this.rebuild(entry.chunk);
    this.advance(true);
  }

  /** Playback step: incremental forward, rebuild when going back. */
  moveTo(ts: number): void {
    if (!this.seeded || ts < this.appliedTs) {
      this.seek(ts);
      return;
    }
    this.cursor = ts;
    this.advance(false);
  }

  private ensure(start: number): ChunkEntry {
    const existing = this.chunks.get(start);
    if (existing) return existing;
    const entry: ChunkEntry = {
      start,
      chunk: null,
      fetchedAt: this.liveNow(),
      promise: Promise.resolve(),
    };
    entry.promise = this.loader(start, start + CHUNK_MS, STEP_MS).then(
      (chunk) => {
        entry.chunk = chunk;
        this.error = null;
        this.evict();
        if (!this.seeded) this.seek(this.cursor);
        else this.advance(false);
      },
      (err: unknown) => {
        this.chunks.delete(start);
        this.error = err instanceof Error ? err.message : String(err);
        this.waiting = false;
        this.onChange();
      },
    );
    this.chunks.set(start, entry);
    return entry;
  }

  /** Re-fetch a chunk that was cut short by "now"; positions stay valid (same order). */
  private refresh(entry: ChunkEntry): void {
    if (this.refreshing) return;
    this.refreshing = true;
    entry.fetchedAt = this.liveNow();
    void this.loader(entry.start, entry.start + CHUNK_MS, STEP_MS)
      .then((chunk) => {
        entry.chunk = chunk;
        this.advance(false);
      })
      .catch(() => {})
      .finally(() => {
        this.refreshing = false;
      });
  }

  private evict(): void {
    if (this.chunks.size <= MAX_CHUNKS) return;
    const here = chunkStart(this.cursor);
    const keep = new Set([here, this.pos.chunk]);
    const victims = [...this.chunks.keys()]
      .filter((k) => !keep.has(k))
      .sort((a, b) => Math.abs(b - here) - Math.abs(a - here));
    while (this.chunks.size > MAX_CHUNKS && victims.length) this.chunks.delete(victims.shift()!);
  }

  private rebuild(chunk: HistoryChunk): void {
    const d = createLiveData();
    for (const s of chunk.initial.sensors) setSensor(d, chunk.from, s);
    setPresence(d, chunk.initial.presence);
    setIncidents(d, chunk.initial.incidents);
    d.ts = chunk.from;
    this.data = d;
    this.seeded = true;
    this.pos = { chunk: chunkStart(chunk.from), frame: 0, event: 0 };
    this.appliedTs = -Infinity;
    this.windowKey = '';
  }

  private applyEvent(e: HistoryEvent): void {
    switch (e.type) {
      case 'access':
        applyAccess(this.data, e.event, this.world);
        return;
      case 'checkpoint':
        applyCheckpoint(this.data, e.event);
        return;
      case 'incident':
        applyIncident(this.data, e.action, e.incident);
    }
  }

  private advance(forceNotify: boolean): void {
    let changed = forceNotify;
    this.waiting = false;
    for (;;) {
      const entry = this.chunks.get(this.pos.chunk);
      if (!entry?.chunk) {
        this.ensure(this.pos.chunk);
        this.waiting = true;
        break;
      }
      const { frames, events } = entry.chunk;
      for (;;) {
        const fTs = this.pos.frame < frames.length ? frames[this.pos.frame].ts : Infinity;
        const ev = events[this.pos.event];
        const eTs = ev ? eventTs(ev, this.data.ts) : Infinity;
        const next = Math.min(fTs, eTs);
        if (next === Infinity || next > this.cursor) break;
        if (eTs <= fTs) {
          this.applyEvent(ev);
          this.pos.event++;
        } else {
          applyTick(this.data, frames[this.pos.frame]);
          this.pos.frame++;
        }
        changed = true;
      }
      const exhausted = this.pos.frame >= frames.length && this.pos.event >= events.length;
      if (exhausted && this.cursor >= this.pos.chunk + CHUNK_MS) {
        this.pos = { chunk: this.pos.chunk + CHUNK_MS, frame: 0, event: 0 };
        continue;
      }
      // Data ran out before the chunk end (fetched near "now"): ask for the rest.
      const lastTs = frames.length ? frames[frames.length - 1].ts : entry.chunk.from;
      if (exhausted && this.cursor > lastTs && entry.fetchedAt < entry.start + CHUNK_MS) {
        this.refresh(entry);
      }
      break;
    }
    this.data.ts = Math.max(this.data.ts, this.cursor);
    this.appliedTs = this.cursor;
    if (this.updateWindow()) changed = true;
    this.prefetch();
    if (changed) {
      this.version++;
      this.onChange();
    }
  }

  private prefetch(): void {
    const here = chunkStart(this.cursor);
    if (this.cursor - here < PREFETCH_AT * CHUNK_MS) return;
    const next = here + CHUNK_MS;
    if (next < this.liveNow()) this.ensure(next);
  }

  /** Positions of a vehicle in loaded chunks between `sinceTs` and the cursor. */
  track(id: number, sinceTs: number): TrackPoint[] {
    const out: TrackPoint[] = [];
    const starts = [...this.chunks.keys()].sort((a, b) => a - b);
    for (const start of starts) {
      const chunk = this.chunks.get(start)?.chunk;
      if (!chunk || start + CHUNK_MS < sinceTs || start > this.cursor) continue;
      for (const f of chunk.frames) {
        if (f.ts < sinceTs || f.ts > this.cursor) continue;
        const v = f.vehicles.find((x) => x.id === id);
        if (v) out.push([f.ts, v.x, v.y, v.floor]);
      }
    }
    return out;
  }

  /** Frames around the cursor (1 before, up to 2 after) as per-vehicle sample buffers. */
  private updateWindow(): boolean {
    const here = chunkStart(this.cursor);
    const cur = this.chunks.get(here)?.chunk;
    if (!cur) return false;
    const prev = this.chunks.get(here - CHUNK_MS)?.chunk;
    const next = this.chunks.get(here + CHUNK_MS)?.chunk;
    const i = lastFrameAtOrBefore(cur.frames, this.cursor);
    const key = `${here}:${i}:${cur.frames.length}:${prev ? 1 : 0}:${next ? 1 : 0}`;
    if (key === this.windowKey) return false;
    this.windowKey = key;

    const before = prev ? prev.frames.slice(-2) : [];
    const list = [...before, ...cur.frames, ...(next ? next.frames.slice(0, 2) : [])];
    const center = before.length + i;
    const win = list.slice(Math.max(0, center - 1), Math.max(0, center) + 3);
    const map = new Map<number, VehicleSample[]>();
    for (const f of win) {
      for (const v of f.vehicles) {
        const buf = map.get(v.id);
        if (buf) buf.push({ ts: f.ts, state: v });
        else map.set(v.id, [{ ts: f.ts, state: v }]);
      }
    }
    this.vehicleWindow = map;
    return true;
  }
}

// ------------------------------------------------------------------ app singleton

const liveNow = () => useLiveStore.getState().clock.now();
const engine = new ReplayEngine(scenePresenceWorld, fetchHistoryChunk, liveNow);
const listeners = new Set<() => void>();
engine.onChange = () => {
  for (const l of listeners) l();
};

/** History data source: same interface as live, read by the scene and widgets. */
export const replaySource: DataSource = {
  mode: 'replay',
  now: () => engine.cursor,
  rate: () => useReplayStore.getState().speed,
  renderDelay: () => 0,
  vehicleBuffer: (id) => engine.vehicleWindow.get(id),
  vehicleIds: () => engine.vehicleWindow.keys(),
  vehicleTrack: (id, since) => engine.track(id, since),
  sensor: (id) => engine.data.sensors.get(id),
  sensorHistory: (id) => engine.data.sensorHistory.get(id),
  presence: () => engine.data.presence,
  employeeLocation: (id) => engine.data.employeeRoom.get(id),
  openIncidents: () => engine.data.incidents.values(),
  recentEvents: () => engine.data.events.toArray(),
  version: () => engine.version,
  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Current history cursor (sim ms); read it in rAF loops instead of subscribing. */
export const getReplayCursor = (): number => engine.cursor;

interface ReplayState {
  active: boolean;
  playing: boolean;
  speed: ReplaySpeed;
  loading: boolean;
  error: string | null;
  open: (ts: number) => void;
  close: () => void;
  seek: (ts: number) => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  setSpeed: (speed: ReplaySpeed) => void;
}

let raf = 0;
let lastFrame = 0;

function loop() {
  raf = requestAnimationFrame(loop);
  const now = performance.now();
  // Cap the step so a background tab does not jump minutes ahead.
  const dt = Math.min(now - lastFrame, 250);
  lastFrame = now;
  const s = useReplayStore.getState();
  if (!s.active) return;
  if (s.playing && !engine.waiting) {
    const target = engine.cursor + dt * s.speed;
    if (target >= liveNow() - LIVE_EDGE_MS) {
      s.close();
      return;
    }
    engine.moveTo(target);
  }
  if (s.loading !== engine.waiting || s.error !== engine.error) {
    useReplayStore.setState({ loading: engine.waiting, error: engine.error });
  }
}

const clampToPast = (ts: number) => Math.min(ts, liveNow() - LIVE_EDGE_MS * 2);

export const useReplayStore = create<ReplayState>()((set, get) => ({
  active: false,
  playing: false,
  speed: 1,
  loading: false,
  error: null,
  open: (ts) => {
    if (!get().active) {
      set({ active: true, playing: true });
      useDataSource.getState().setSource(replaySource);
      lastFrame = performance.now();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(loop);
    }
    get().seek(ts);
  },
  close: () => {
    cancelAnimationFrame(raf);
    set({ active: false, playing: false, loading: false, error: null });
    useDataSource.getState().setSource(liveSource);
  },
  seek: (ts) => {
    engine.seek(clampToPast(ts));
    set({ loading: engine.waiting });
  },
  play: () => set({ playing: true }),
  pause: () => set({ playing: false }),
  togglePlay: () => set((s) => ({ playing: !s.playing })),
  setSpeed: (speed) => set({ speed }),
}));

/** Public API (B-14 and others): open history at a moment. */
export function openReplayAt(ts: number): void {
  useReplayStore.getState().open(ts);
}
