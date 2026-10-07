import { describe, expect, it } from 'vitest';
import type { BuildingSeries, VehicleUsage } from '../api/analytics';
import type { BuildingType } from '../api/wsTypes';
import { groupByBuildingType, vehicleUsageOption } from './options';
import { CATEGORICAL } from './theme';

const ts = ['2026-10-07T07:00:00Z', '2026-10-07T07:05:00Z'];

function series(building_id: number | null, values: (number | null)[]): BuildingSeries {
  return {
    building_id,
    code: String(building_id),
    name: '',
    points: values.map((value, i) => ({ ts: ts[i], value })),
  };
}

const types: Record<number, BuildingType> = { 1: 'office', 2: 'warehouse', 3: 'office' };

describe('groupByBuildingType', () => {
  it('sums buildings of a type and keeps a fixed type order with outdoor last', () => {
    const groups = groupByBuildingType(
      [series(1, [1, 2]), series(null, [5, 0]), series(3, [null, 4]), series(2, [7, 7])],
      (id) => types[id],
    );
    expect(groups.map((g) => g.key)).toEqual(['warehouse', 'office', 'outdoor']);
    expect(groups[1].points).toEqual([
      [ts[0], 1],
      [ts[1], 6],
    ]);
  });

  it('skips buildings of unknown type', () => {
    expect(groupByBuildingType([series(99, [1, 1])], () => undefined)).toEqual([]);
  });
});

describe('vehicleUsageOption', () => {
  it('puts the most utilized vehicle on top and converts seconds to hours', () => {
    const usage = (code: string, pct: number, moving: number): VehicleUsage => ({
      vehicle_id: 1,
      code,
      type: 'truck',
      name: '',
      moving_s: moving,
      idle_s: 0,
      loading_s: 0,
      mileage_km: 0,
      utilization_pct: pct,
    });
    const option = vehicleUsageOption([usage('A', 90, 3600), usage('B', 10, 1800)]) as {
      yAxis: { data: string[] };
      series: { name: string; data: number[]; color: string }[];
    };
    // Category axes draw bottom-up: the last item is on top.
    expect(option.yAxis.data).toEqual(['B', 'A']);
    expect(option.series[0].data).toEqual([0.5, 1]);
    expect(CATEGORICAL).toHaveLength(8);
  });
});
