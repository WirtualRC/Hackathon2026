import { describe, expect, it } from 'vitest';
import type { IncidentDTO } from '../api/wsTypes';
import {
  canHandleIncident,
  freshCriticals,
  incidentPlace,
  relativeTime,
  sortIncidents,
} from './incidents';

function incident(over: Partial<IncidentDTO>): IncidentDTO {
  return {
    id: 1,
    type: 'speeding',
    severity: 'warning',
    status: 'new',
    started_at: 0,
    acknowledged_at: null,
    resolved_at: null,
    dedup_key: 'k',
    building_id: null,
    room_id: null,
    x: null,
    y: null,
    floor: null,
    vehicle_id: null,
    employee_id: null,
    sensor_id: null,
    title: 't',
    details: {},
    assignee_user_id: null,
    comments: [],
    ...over,
  };
}

describe('sortIncidents', () => {
  it('puts critical first, then the newest', () => {
    const list = [
      incident({ id: 1, severity: 'info', started_at: 50 }),
      incident({ id: 2, severity: 'critical', started_at: 10 }),
      incident({ id: 3, severity: 'warning', started_at: 30 }),
      incident({ id: 4, severity: 'critical', started_at: 20 }),
      incident({ id: 5, severity: 'warning', started_at: 40 }),
    ];
    expect(sortIncidents(list).map((i) => i.id)).toEqual([4, 2, 5, 3, 1]);
  });
});

describe('canHandleIncident', () => {
  it('lets admin and dispatcher handle everything', () => {
    expect(canHandleIncident('admin', 'speeding')).toBe(true);
    expect(canHandleIncident('dispatcher', 'sensor_offline')).toBe(true);
  });

  it('limits security to security incidents', () => {
    expect(canHandleIncident('security', 'fire')).toBe(true);
    expect(canHandleIncident('security', 'unauthorized_access')).toBe(true);
    expect(canHandleIncident('security', 'speeding')).toBe(false);
    expect(canHandleIncident(undefined, 'fire')).toBe(false);
  });
});

describe('incidentPlace', () => {
  const scene = {
    vehiclesById: new Map([[7, { code: 'TR-07', name: 'КАМАЗ' }]]),
    buildingsById: new Map([[1, { code: 'WH-1', name: 'Склад готовой продукции' }]]),
    roomsById: new Map([[10, { name: 'Зона хранения A' }]]),
    sensorsById: new Map([[3, { name: 'Климат в серверной' }]]),
    employeesById: new Map([[5, { full_name: 'Иванов Иван Иванович' }]]),
  } as unknown as Parameters<typeof incidentPlace>[1];

  it('names the vehicle', () => {
    expect(incidentPlace(incident({ vehicle_id: 7 }), scene)).toBe('TR-07 · КАМАЗ');
  });

  it('names the room in its building, and the person', () => {
    const inc = incident({ building_id: 1, room_id: 10, employee_id: 5 });
    expect(incidentPlace(inc, scene)).toBe('WH-1 · Зона хранения A · Иванов Иван Иванович');
  });

  it('falls back to the building, the sensor, the site', () => {
    expect(incidentPlace(incident({ building_id: 1 }), scene)).toBe(
      'WH-1 · Склад готовой продукции',
    );
    expect(incidentPlace(incident({ sensor_id: 3 }), scene)).toBe('Климат в серверной');
    expect(incidentPlace(incident({}), scene)).toBe('Территория');
  });
});

describe('relativeTime', () => {
  it('speaks Russian in sim time', () => {
    expect(relativeTime(30_000, 0)).toBe('только что');
    expect(relativeTime(5 * 60_000, 0)).toBe('5 мин назад');
    expect(relativeTime(120 * 60_000, 0)).toBe('2 ч назад');
    expect(relativeTime(135 * 60_000, 0)).toBe('2 ч 15 мин назад');
    expect(relativeTime(0, 10_000)).toBe('только что'); // clock estimate slightly behind
  });
});

describe('freshCriticals', () => {
  const critical = (id: number, status: IncidentDTO['status'] = 'new') =>
    incident({ id, severity: 'critical', status });

  it('stays silent about what was already open when the page opened', () => {
    const first = freshCriticals(null, [critical(1)]);
    expect(first.fresh).toEqual([]);
    expect(freshCriticals(first.seen, [critical(1)]).fresh).toEqual([]);
  });

  it('announces each new critical once', () => {
    let { seen } = freshCriticals(null, []);
    const second = freshCriticals(seen, [critical(1), incident({ id: 2 })]);
    expect(second.fresh.map((i) => i.id)).toEqual([1]);
    seen = second.seen;
    expect(freshCriticals(seen, [critical(1)]).fresh).toEqual([]);
  });

  it('announces a warning raised to critical, but not acknowledged ones', () => {
    const { seen } = freshCriticals(null, [incident({ id: 3 })]);
    expect(freshCriticals(seen, [critical(3)]).fresh.map((i) => i.id)).toEqual([3]);
    expect(freshCriticals(new Set(), [critical(4, 'acknowledged')]).fresh).toEqual([]);
  });
});
