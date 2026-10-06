import { useMemo, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { IncidentDTO, SensorState } from '../api/wsTypes';
import type { RingBuffer } from '../lib/ringBuffer';
import { useLiveStore } from './live';
import { type FeedEvent, type TrackPoint, trackSince, type VehicleSample } from './liveState';

/** Live rendering lags one real second behind the newest data (smooth interpolation). */
export const RENDER_DELAY_REAL_MS = 1000;

/**
 * What the scene and widgets read. The scene never knows whether it shows LIVE or
 * history: it only talks to the active source (`getSource()` in useFrame,
 * `useSourceVersion()` in React widgets).
 */
export interface DataSource {
  mode: 'live' | 'replay';
  /** Current sim time, ms. */
  now(): number;
  /** Sim ms per real ms. */
  rate(): number;
  /** How far behind `now()` vehicles are rendered, sim ms (live: one real second). */
  renderDelay(): number;
  vehicleBuffer(id: number): readonly VehicleSample[] | undefined;
  vehicleIds(): Iterable<number>;
  /** Recent positions of a vehicle since `sinceTs` (sim ms), oldest first. */
  vehicleTrack(id: number, sinceTs: number): TrackPoint[];
  sensor(id: number): SensorState | undefined;
  sensorHistory(id: number): RingBuffer<[number, number]> | undefined;
  presence(): ReadonlyMap<string, readonly number[]>;
  employeeLocation(employeeId: number): string | undefined;
  openIncidents(): Iterable<IncidentDTO>;
  /** Oldest first. */
  recentEvents(): readonly FeedEvent[];
  version(): number;
  subscribe(listener: () => void): () => void;
}

const live = () => useLiveStore.getState();

export const liveSource: DataSource = {
  mode: 'live',
  now: () => live().clock.now(),
  rate: () => live().clock.rate,
  renderDelay: () => RENDER_DELAY_REAL_MS * live().clock.rate,
  vehicleBuffer: (id) => live().data.vehicleBuffers.get(id),
  vehicleIds: () => live().data.vehicleBuffers.keys(),
  vehicleTrack: (id, since) => trackSince(live().data, id, since),
  sensor: (id) => live().data.sensors.get(id),
  sensorHistory: (id) => live().data.sensorHistory.get(id),
  presence: () => live().data.presence,
  employeeLocation: (id) => live().data.employeeRoom.get(id),
  openIncidents: () => live().data.incidents.values(),
  recentEvents: () => live().data.events.toArray(),
  version: () => live().version,
  subscribe: (listener) =>
    useLiveStore.subscribe((s, prev) => {
      if (s.version !== prev.version) listener();
    }),
};

interface DataSourceState {
  source: DataSource;
  setSource: (source: DataSource) => void;
}

export const useDataSource = create<DataSourceState>()((set) => ({
  source: liveSource,
  setSource: (source) => set({ source }),
}));

/** For useFrame and other non-React code. */
export const getSource = (): DataSource => useDataSource.getState().source;

/**
 * Re-renders the caller at most once per `intervalMs` when the active source changes.
 * Returns the source and a counter to use as a memo dependency.
 */
export function useSourceVersion(intervalMs = 1000): { source: DataSource; version: number } {
  const source = useDataSource((s) => s.source);
  const store = useMemo(() => {
    let version = 0;
    return {
      getSnapshot: () => version,
      subscribe: (notify: () => void) => {
        let timer: ReturnType<typeof setTimeout> | null = null;
        let last = 0;
        const unsubscribe = source.subscribe(() => {
          if (timer !== null) return;
          const wait = Math.max(0, intervalMs - (performance.now() - last));
          timer = setTimeout(() => {
            timer = null;
            last = performance.now();
            version++;
            notify();
          }, wait);
        });
        return () => {
          unsubscribe();
          if (timer !== null) clearTimeout(timer);
        };
      },
    };
  }, [source, intervalMs]);
  const version = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return { source, version };
}
