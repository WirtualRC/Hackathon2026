import { describe, expect, it } from 'vitest';
import { buildFixtureWorld } from '../mock/fixtureScene';
import { floorKey, indexScene, useSceneStore } from './scene';

describe('scene store', () => {
  const { scene } = buildFixtureWorld();

  it('indexes rooms per building floor and corridors', () => {
    const idx = indexScene(scene);
    const adm = scene.buildings.find((b) => b.code === 'ADM-1')!;
    for (let f = 1; f <= adm.floors; f++) {
      const rooms = idx.roomsByBuildingFloor.get(floorKey(adm.id, f))!;
      expect(rooms.length).toBeGreaterThan(1);
      const corridor = idx.corridorByBuildingFloor.get(floorKey(adm.id, f))!;
      expect(idx.roomsById.get(corridor)!.type).toBe('corridor');
    }
  });

  it('indexes sensors and reader roles', () => {
    const idx = indexScene(scene);
    expect(idx.sensorsById.size).toBe(scene.sensors.length);
    const total = [...idx.sensorsByBuilding.values()].reduce((n, l) => n + l.length, 0);
    expect(total).toBe(scene.sensors.filter((s) => s.building_id !== null).length);
    expect([...idx.readerRoles.values()]).toContain('turnstile');
  });

  it('setScene marks the store loaded and bumps version', () => {
    const before = useSceneStore.getState().version;
    useSceneStore.getState().setScene(scene);
    const s = useSceneStore.getState();
    expect(s.loaded).toBe(true);
    expect(s.version).toBe(before + 1);
    expect(s.vehiclesById.size).toBe(20);
  });
});
