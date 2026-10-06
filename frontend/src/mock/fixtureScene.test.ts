import { describe, expect, it } from 'vitest';
import { bbox, pointInPolygon } from '../lib/polygon';
import { buildFixtureWorld } from './fixtureScene';

// Subset of the B-01 validation rules, so the mock world behaves like the real seed.
describe('fixture world', () => {
  const { scene } = buildFixtureWorld();
  const rooms = scene.buildings.flatMap((b) => b.rooms);

  it('is deterministic', () => {
    expect(JSON.stringify(buildFixtureWorld().scene)).toBe(JSON.stringify(scene));
  });

  it('has the expected size', () => {
    expect(scene.buildings).toHaveLength(10);
    expect(scene.vehicles).toHaveLength(20);
    expect(scene.employees.length).toBeGreaterThanOrEqual(55);
    expect(scene.sensors.length).toBeGreaterThan(80);
  });

  it('keeps buildings apart and inside the site', () => {
    const boxes = scene.buildings.map((b) => bbox(b.footprint));
    for (const box of boxes) {
      expect(box.minX).toBeGreaterThanOrEqual(0);
      expect(box.minY).toBeGreaterThanOrEqual(0);
      expect(box.maxX).toBeLessThanOrEqual(scene.site.width);
      expect(box.maxY).toBeLessThanOrEqual(scene.site.height);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const gap = Math.max(b.minX - a.maxX, a.minX - b.maxX, b.minY - a.maxY, a.minY - b.maxY);
        expect(
          gap,
          `${scene.buildings[i].code} vs ${scene.buildings[j].code}`,
        ).toBeGreaterThanOrEqual(10);
      }
    }
  });

  it('has exactly one corridor per floor', () => {
    for (const b of scene.buildings) {
      for (let f = 1; f <= b.floors; f++) {
        const corridors = b.rooms.filter((r) => r.floor === f && r.type === 'corridor');
        expect(corridors, `${b.code} floor ${f}`).toHaveLength(1);
      }
    }
  });

  it('places rooms inside their building', () => {
    for (const b of scene.buildings) {
      const box = bbox(b.footprint);
      for (const r of b.rooms) {
        const rb = bbox(r.polygon);
        expect(rb.minX).toBeGreaterThanOrEqual(box.minX - 0.5);
        expect(rb.maxX).toBeLessThanOrEqual(box.maxX + 0.5);
        expect(rb.minY).toBeGreaterThanOrEqual(box.minY - 0.5);
        expect(rb.maxY).toBeLessThanOrEqual(box.maxY + 0.5);
      }
    }
  });

  it('gives every non-corridor room a reader and every dock a gate and a road node', () => {
    for (const r of rooms.filter((rm) => rm.type !== 'corridor')) {
      const readers = scene.sensors.filter(
        (s) => s.type === 'access_reader' && s.room_id === r.id && s.config.role === 'room',
      );
      expect(readers, r.code).toHaveLength(1);
    }
    for (const dock of rooms.filter((rm) => rm.type === 'dock')) {
      expect(scene.sensors.some((s) => s.type === 'dock_gate' && s.room_id === dock.id)).toBe(true);
      expect(scene.roads.nodes.some((n) => n.kind === 'dock' && n.ref === dock.code)).toBe(true);
    }
    expect(scene.sensors.filter((s) => s.type === 'lpr_camera')).toHaveLength(2);
    expect(scene.sensors.filter((s) => s.config.role === 'turnstile')).toHaveLength(1);
  });

  it('puts room sensors inside their rooms', () => {
    const byId = new Map(rooms.map((r) => [r.id, r]));
    for (const s of scene.sensors) {
      if (s.room_id === null) continue;
      const room = byId.get(s.room_id)!;
      expect(pointInPolygon(s.x, s.y, room.polygon), s.code).toBe(true);
      expect(s.floor).toBe(room.floor);
    }
  });

  it('has a connected road graph', () => {
    const adj = new Map<string, string[]>();
    for (const [a, b] of scene.roads.edges) {
      adj.set(a, [...(adj.get(a) ?? []), b]);
      adj.set(b, [...(adj.get(b) ?? []), a]);
    }
    const seen = new Set<string>([scene.roads.nodes[0].id]);
    const queue = [scene.roads.nodes[0].id];
    while (queue.length) {
      for (const n of adj.get(queue.pop()!) ?? []) {
        if (!seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
    expect(seen.size).toBe(scene.roads.nodes.length);
  });

  it('has unique codes', () => {
    const codes = [
      ...scene.buildings.map((b) => b.code),
      ...rooms.map((r) => r.code),
      ...scene.sensors.map((s) => s.code),
      ...scene.vehicles.map((v) => v.code),
    ];
    expect(new Set(codes).size).toBe(codes.length);
  });
});
