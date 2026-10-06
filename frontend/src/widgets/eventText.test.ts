import { describe, expect, it } from 'vitest';
import type { IncidentDTO } from '../api/wsTypes';
import { buildFixtureWorld } from '../mock/fixtureScene';
import { indexScene } from '../store/scene';
import { describeEvent } from './eventText';

const scene = indexScene(buildFixtureWorld().scene);
const server = [...scene.roomsById.values()].find((r) => r.type === 'server')!;
const reader = scene.sensors.find((s) => s.room_id === server.id && s.type === 'access_reader')!;
const emp = scene.employeesById.get(1)!;

describe('describeEvent', () => {
  it('formats granted and denied access', () => {
    const base = {
      ts: 0,
      employee_id: 1,
      card_id: 'C0001',
      sensor_id: reader.id,
      room_id: server.id,
      building_id: server.building_id,
      direction: 'in' as const,
    };
    const ok = describeEvent({ kind: 'access', ts: 0, event: { ...base, granted: true } }, scene);
    expect(ok.tone).toBe('normal');
    expect(ok.text).toContain('→');
    expect(ok.text).toContain('Серверная');
    expect(ok.text.startsWith(emp.full_name.split(' ')[0])).toBe(true);
    const denied = describeEvent(
      { kind: 'access', ts: 0, event: { ...base, granted: false } },
      scene,
    );
    expect(denied.tone).toBe('bad');
    expect(denied.text).toMatch(/^✕ .* — доступ запрещён$/);
  });

  it('formats checkpoint events', () => {
    const ev = {
      ts: 0,
      sensor_id: 1,
      plate: 'А123ВС 77',
      vehicle_id: 1,
      direction: 'in' as const,
      recognized: true,
      allowed: true,
    };
    expect(describeEvent({ kind: 'checkpoint', ts: 0, event: ev }, scene).text).toBe(
      'Въезд: А123ВС 77 — разрешён',
    );
  });

  it('formats incident lifecycle', () => {
    const inc = { title: 'Пожар', severity: 'critical', status: 'new' } as IncidentDTO;
    expect(
      describeEvent({ kind: 'incident', ts: 0, action: 'created', incident: inc }, scene),
    ).toEqual({
      text: '⚠ Пожар',
      tone: 'bad',
    });
    expect(
      describeEvent(
        { kind: 'incident', ts: 0, action: 'updated', incident: { ...inc, status: 'resolved' } },
        scene,
      ).tone,
    ).toBe('good');
  });
});
