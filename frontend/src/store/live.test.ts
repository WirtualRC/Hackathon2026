import { describe, expect, it } from 'vitest';
import type {
  AccessEvent,
  AccessReaderRole,
  IncidentDTO,
  SnapshotMessage,
  VehicleState,
} from '../api/wsTypes';
import { MockEngine } from '../mock/mockEngine';
import { getFixtureWorld } from '../mock/fixtureScene';
import {
  applyAccess,
  applyIncident,
  applySnapshot,
  applyTick,
  createLiveData,
  VEHICLE_BUFFER_SIZE,
} from './liveState';
import { nextLocation, type PresenceWorld } from './presence';
import { floorKey, indexScene } from './scene';

const vehicle = (id: number, x: number): VehicleState => ({
  id,
  x,
  y: 0,
  floor: 0,
  heading: 0,
  speed: 10,
  energy_level: 80,
  status: 'moving',
});

const snapshot = (over: Partial<SnapshotMessage> = {}): SnapshotMessage => ({
  type: 'snapshot',
  ts: 1000,
  vehicles: [vehicle(1, 0)],
  sensors: [{ id: 5, value: 20, payload: {}, status: 'ok' }],
  presence: { outdoor: [7], '10': [8] },
  incidents: [],
  ...over,
});

// Tiny world: building 1 with corridor 100 (floor 1), room 101 (floor 1), corridor 200 (floor 2).
const roles: Record<number, AccessReaderRole> = {
  1: 'turnstile',
  2: 'building_entrance',
  3: 'room',
};
const world: PresenceWorld = {
  readerRole: (id) => roles[id],
  corridorOf: (b, f) => (b === 1 ? ({ 1: 100, 2: 200 } as Record<number, number>)[f] : undefined),
  roomFloor: (r) => (({ 101: 1, 201: 2 }) as Record<number, number>)[r],
};

const access = (over: Partial<AccessEvent>): AccessEvent => ({
  ts: 2000,
  employee_id: 7,
  card_id: 'C0007',
  sensor_id: 1,
  room_id: null,
  building_id: 1,
  direction: 'in',
  granted: true,
  ...over,
});

describe('presence.nextLocation', () => {
  it('follows turnstile, entrance and room readers', () => {
    expect(nextLocation(null, access({}), 'turnstile', world)).toBe('outdoor');
    expect(nextLocation('outdoor', access({ direction: 'out' }), 'turnstile', world)).toBeNull();
    expect(nextLocation('outdoor', access({}), 'building_entrance', world)).toBe('100');
    expect(nextLocation('100', access({ direction: 'out' }), 'building_entrance', world)).toBe(
      'outdoor',
    );
    expect(nextLocation('100', access({ room_id: 101 }), 'room', world)).toBe('101');
    expect(nextLocation('201', access({ room_id: 201, direction: 'out' }), 'room', world)).toBe(
      '200',
    );
  });

  it('ignores denied events', () => {
    expect(nextLocation('100', access({ room_id: 101, granted: false }), 'room', world)).toBe(
      '100',
    );
  });
});

describe('live reducers', () => {
  it('applies snapshot then ticks and caps the vehicle buffer', () => {
    const d = createLiveData();
    applySnapshot(d, snapshot());
    for (let i = 1; i <= 10; i++) {
      applyTick(d, {
        type: 'tick',
        ts: 1000 + i * 1000,
        vehicles: [vehicle(1, i)],
        sensors: i === 3 ? [{ id: 5, value: 25, payload: {}, status: 'warning' }] : [],
      });
    }
    const buf = d.vehicleBuffers.get(1)!;
    expect(buf).toHaveLength(VEHICLE_BUFFER_SIZE);
    expect(buf.map((s) => s.state.x)).toEqual([7, 8, 9, 10]);
    expect(d.sensors.get(5)!.status).toBe('warning');
    expect(
      d.sensorHistory
        .get(5)!
        .toArray()
        .map(([, v]) => v),
    ).toEqual([20, 25]);
    // The track keeps every moved position (1 m apart here).
    expect(
      d.tracks
        .get(1)!
        .toArray()
        .map((p) => p[1]),
    ).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('moves people on access events', () => {
    const d = createLiveData();
    applySnapshot(d, snapshot());
    applyAccess(d, access({ sensor_id: 2 }), world); // 7: outdoor -> corridor 100
    expect(d.presence.get('outdoor')).toEqual([]);
    expect(d.presence.get('100')).toEqual([7]);
    expect(d.employeeRoom.get(7)).toBe('100');
    applyAccess(d, access({ sensor_id: 3, room_id: 101 }), world);
    expect(d.presence.get('101')).toEqual([7]);
    expect(d.events.size).toBe(2);
  });

  it('keeps only open incidents', () => {
    const d = createLiveData();
    applySnapshot(d, snapshot());
    const inc = { id: 3, status: 'new', started_at: 1500 } as IncidentDTO;
    applyIncident(d, 'created', inc);
    expect(d.incidents.has(3)).toBe(true);
    applyIncident(d, 'updated', { ...inc, status: 'resolved', resolved_at: 3000 });
    expect(d.incidents.has(3)).toBe(false);
  });
});

describe('mock engine through live reducers', () => {
  it('replaying the log from a keyframe reproduces the engine presence', () => {
    const engine = new MockEngine();
    const idx = indexScene(getFixtureWorld().scene);
    const sceneWorld: PresenceWorld = {
      readerRole: (id) => idx.readerRoles.get(id),
      corridorOf: (b, f) => idx.corridorByBuildingFloor.get(floorKey(b, f)),
      roomFloor: (r) => idx.roomsById.get(r)?.floor,
    };
    const first = engine.keyframes[0];
    const d = createLiveData();
    applySnapshot(d, first.snapshot);
    let accessEvents = 0;
    for (const { ts, msg } of engine.log) {
      if (ts <= first.ts) continue;
      if (msg.type === 'tick') applyTick(d, msg);
      else if (msg.type === 'access') {
        accessEvents++;
        applyAccess(d, msg.event, sceneWorld);
      } else if (msg.type === 'incident') applyIncident(d, msg.action, msg.incident);
    }
    expect(accessEvents).toBeGreaterThan(20);
    const expected = engine.snapshot().presence;
    for (const [key, ids] of Object.entries(expected)) {
      expect(
        [...(d.presence.get(key) ?? [])].sort((a, b) => a - b),
        key,
      ).toEqual(ids);
    }
    expect(d.vehicleBuffers.size).toBe(20);
  });
});
