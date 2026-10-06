import { describe, expect, it } from 'vitest';
import type { IncidentDTO, SensorState, VehicleState } from '../api/wsTypes';
import { RingBuffer } from '../lib/ringBuffer';
import { buildFixtureWorld } from '../mock/fixtureScene';
import type { VehicleSample } from './liveState';
import { indexScene } from './scene';
import {
  buildingStatuses,
  incidentCounts,
  peopleCounts,
  sensorStatusCounts,
  storageFill,
  totalPowerKw,
  tourStops,
  vehicleStatusCounts,
} from './selectors';
import type { DataSource } from './source';

const scene = indexScene(buildFixtureWorld().scene);

function fakeSource(over: {
  sensors?: Map<number, SensorState>;
  presence?: Map<string, number[]>;
  vehicles?: Map<number, VehicleSample[]>;
  incidents?: IncidentDTO[];
}): DataSource {
  const sensors = over.sensors ?? new Map();
  const vehicles = over.vehicles ?? new Map();
  return {
    mode: 'live',
    now: () => 0,
    rate: () => 1,
    renderDelay: () => 0,
    vehicleBuffer: (id) => vehicles.get(id),
    vehicleIds: () => vehicles.keys(),
    vehicleTrack: () => [],
    sensor: (id) => sensors.get(id),
    sensorHistory: () => new RingBuffer(1),
    presence: () => over.presence ?? new Map(),
    employeeLocation: () => undefined,
    openIncidents: () => over.incidents ?? [],
    recentEvents: () => [],
    version: () => 0,
    subscribe: () => () => {},
  };
}

const ok = (id: number, value: number | null, status: SensorState['status'] = 'ok') => ({
  id,
  value,
  payload: {},
  status,
});

describe('selectors', () => {
  it('counts people on site, outdoors and in buildings', () => {
    const corridor = [...scene.corridorByBuildingFloor.values()][0];
    const src = fakeSource({
      presence: new Map([
        ['outdoor', [1, 2]],
        [String(corridor), [3, 4, 5]],
      ]),
    });
    expect(peopleCounts(src)).toEqual({ total: 5, outdoor: 2, inBuildings: 3 });
    const room = scene.roomsById.get(corridor)!;
    expect(buildingStatuses(src, scene).get(room.building_id)!.people).toBe(3);
  });

  it('counts vehicles by their latest status', () => {
    const v = (status: VehicleState['status']): VehicleSample[] => [
      {
        ts: 0,
        state: { id: 0, x: 0, y: 0, floor: 0, heading: 0, speed: 0, energy_level: 50, status },
      },
    ];
    const src = fakeSource({
      vehicles: new Map([
        [1, v('moving')],
        [2, v('moving')],
        [3, v('loading')],
      ]),
    });
    expect(vehicleStatusCounts(src, [1, 2, 3, 4])).toEqual({
      moving: 2,
      idle: 0,
      loading: 1,
      offline: 1,
    });
  });

  it('averages storage fill per warehouse, skipping offline sensors', () => {
    const fills = scene.sensors.filter((s) => s.type === 'storage_fill');
    const wh1 = scene.buildings.find((b) => b.code === 'WH-1')!;
    const wh1Fills = fills.filter((s) => s.building_id === wh1.id);
    const sensors = new Map<number, SensorState>();
    wh1Fills.forEach((s, i) => sensors.set(s.id, ok(s.id, i === 0 ? 40 : 60)));
    sensors.set(wh1Fills[0].id, ok(wh1Fills[0].id, 40, 'warning'));
    const other = fills.find((s) => s.building_id !== wh1.id)!;
    sensors.set(other.id, ok(other.id, 99, 'offline'));
    const res = storageFill(fakeSource({ sensors }), scene);
    const w = res.warehouses.find((x) => x.building.id === wh1.id)!;
    expect(w.fill).toBeCloseTo((40 + 60 * (wh1Fills.length - 1)) / wh1Fills.length);
    expect(w.status).toBe('warning');
    expect(res.average).toBeCloseTo(w.fill!);
  });

  it('sums power and counts sensor statuses and incidents', () => {
    const meters = scene.sensors.filter((s) => s.type === 'energy_meter');
    const sensors = new Map<number, SensorState>([
      [meters[0].id, ok(meters[0].id, 100)],
      [meters[1].id, ok(meters[1].id, 50)],
      [meters[2].id, ok(meters[2].id, 1000, 'offline')],
    ]);
    const src = fakeSource({
      sensors,
      incidents: [
        { severity: 'critical', status: 'new' } as IncidentDTO,
        { severity: 'warning', status: 'acknowledged' } as IncidentDTO,
      ],
    });
    expect(totalPowerKw(src, scene)).toBe(150);
    const counts = sensorStatusCounts(src, scene);
    expect(counts.ok).toBe(2);
    expect(counts.offline).toBe(scene.sensors.length - 2);
    expect(incidentCounts(src)).toMatchObject({
      critical: 1,
      warning: 1,
      total: 2,
      unacknowledged: 1,
    });
  });
});

describe('tourStops', () => {
  it('puts alarm buildings first and includes loading trucks', () => {
    const smoke = scene.sensors.find((s) => s.type === 'smoke')!;
    const truck = scene.vehicles.find((v) => v.type === 'truck')!;
    const src = fakeSource({
      sensors: new Map([[smoke.id, ok(smoke.id, 0.9, 'alarm')]]),
      vehicles: new Map([
        [
          truck.id,
          [
            {
              ts: 0,
              state: {
                id: truck.id,
                x: 0,
                y: 0,
                floor: 0,
                heading: 0,
                speed: 0,
                energy_level: 80,
                status: 'loading' as const,
              },
            },
          ],
        ],
      ]),
    });
    const stops = tourStops(src, scene);
    expect(stops[0]).toMatchObject({ kind: 'building', id: smoke.building_id });
    expect(stops.some((s) => s.kind === 'vehicle' && s.id === truck.id)).toBe(true);
  });
});
