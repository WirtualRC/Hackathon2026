import { describe, expect, it } from 'vitest';
import type { HistoryChunk, HistoryEvent } from '../api/historyTypes';
import type { AccessReaderRole, TickMessage } from '../api/wsTypes';
import type { PresenceWorld } from './presence';
import { CHUNK_MS, ReplayEngine } from './replay';

// Synthetic history: vehicle 1 moves 1 m per second (x = seconds since T0), sensor 5
// reports the same number, employee 7 enters building 1 (corridor 100) at T0 + 90 s.
const T0 = 10 * CHUNK_MS;
const ENTER_AT = T0 + 90_000;

const roles: Record<number, AccessReaderRole> = { 2: 'building_entrance' };
const world: PresenceWorld = {
  readerRole: (id) => roles[id],
  corridorOf: (b, f) => (b === 1 && f === 1 ? 100 : undefined),
  roomFloor: () => 1,
};

function frame(ts: number): TickMessage {
  const x = (ts - T0) / 1000;
  return {
    type: 'tick',
    ts,
    vehicles: [
      { id: 1, x, y: 0, floor: 0, heading: 0, speed: 3.6, energy_level: 50, status: 'moving' },
    ],
    sensors: [{ id: 5, value: x, payload: {}, status: 'ok' }],
  };
}

function makeLoader(log: number[]) {
  return async (from: number, to: number, step: number): Promise<HistoryChunk> => {
    log.push(from);
    const frames: TickMessage[] = [];
    for (let ts = from; ts < to; ts += step) frames.push(frame(ts));
    const events: HistoryEvent[] =
      ENTER_AT >= from && ENTER_AT < to
        ? [
            {
              type: 'access',
              event: {
                ts: ENTER_AT,
                employee_id: 7,
                card_id: 'C7',
                sensor_id: 2,
                room_id: null,
                building_id: 1,
                direction: 'in',
                granted: true,
              },
            },
          ]
        : [];
    const inside = from > ENTER_AT;
    return {
      from,
      to,
      step,
      initial: {
        sensors: [{ id: 5, value: (from - T0) / 1000 - 1, payload: {}, status: 'ok' }],
        presence: inside ? { outdoor: [], '100': [7] } : { outdoor: [7] },
        incidents: [],
      },
      frames,
      events,
    };
  };
}

function setup(liveNow = T0 + 3 * CHUNK_MS) {
  const log: number[] = [];
  const engine = new ReplayEngine(world, makeLoader(log), () => liveNow);
  return { engine, log };
}

describe('ReplayEngine', () => {
  it('reconstructs the state at the cursor after a seek', async () => {
    const { engine } = setup();
    engine.seek(T0 + 60_500);
    expect(engine.waiting).toBe(true);
    await engine.idle();
    expect(engine.waiting).toBe(false);
    expect(engine.data.sensors.get(5)!.value).toBe(60);
    expect(engine.data.presence.get('outdoor')).toEqual([7]);
  });

  it('applies events up to the cursor while playing forward', async () => {
    const { engine } = setup();
    engine.seek(T0 + 80_000);
    await engine.idle();
    engine.moveTo(ENTER_AT + 1);
    expect(engine.data.presence.get('100')).toEqual([7]);
    expect(engine.data.events.size).toBe(1);
  });

  it('rebuilds from the chunk initial when going backwards', async () => {
    const { engine } = setup();
    engine.seek(T0 + 120_000);
    await engine.idle();
    expect(engine.data.presence.get('100')).toEqual([7]);
    engine.moveTo(T0 + 30_000);
    expect(engine.data.presence.get('100') ?? []).toEqual([]);
    expect(engine.data.presence.get('outdoor')).toEqual([7]);
    expect(engine.data.sensors.get(5)!.value).toBe(30);
  });

  it('gives vehicles a window around the cursor for interpolation', async () => {
    const { engine } = setup();
    engine.seek(T0 + 42_400);
    await engine.idle();
    const buf = engine.vehicleWindow.get(1)!;
    expect(buf[0].ts).toBeLessThanOrEqual(T0 + 42_400);
    expect(buf[buf.length - 1].ts).toBeGreaterThan(T0 + 42_400);
    expect(buf.map((s) => s.state.x)).toEqual([41, 42, 43, 44]);
  });

  it('builds a vehicle track from loaded frames up to the cursor', async () => {
    const { engine } = setup();
    engine.seek(T0 + 42_400);
    await engine.idle();
    const xs = engine.track(1, T0 + 30_000).map((p) => p[1]);
    expect(xs[0]).toBe(30);
    expect(xs[xs.length - 1]).toBe(42);
  });

  it('prefetches the next chunk and plays across the boundary', async () => {
    const { engine, log } = setup();
    engine.seek(T0 + 0.8 * CHUNK_MS);
    await engine.idle();
    expect(log).toEqual([T0, T0 + CHUNK_MS]);
    engine.moveTo(T0 + CHUNK_MS + 5_000);
    expect(engine.waiting).toBe(false);
    expect(engine.data.sensors.get(5)!.value).toBe(CHUNK_MS / 1000 + 5);
  });

  it('keeps at most three chunks', async () => {
    const { engine } = setup(T0 + 20 * CHUNK_MS);
    for (let k = 0; k < 6; k++) {
      engine.seek(T0 + k * CHUNK_MS + 1000);
      await engine.idle();
    }
    expect(engine.loadedChunks().length).toBeLessThanOrEqual(3);
  });
});
