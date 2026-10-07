// Pure ECharts option builders for the analytics page (unit-tested in options.test.ts).
import type { EChartsCoreOption } from 'echarts/core';
import type { BuildingSeries, IncidentStats, VehicleUsage } from '../api/analytics';
import type { BuildingType, VehicleStatus } from '../api/wsTypes';
import { incidentTypeRu, vehicleStatusRu } from '../i18n/enums';
import { num } from '../lib/format';
import { vehicleStatusColors } from '../theme';
import { CATEGORICAL, INK } from './theme';

/** Fixed slot per building type: a type keeps its colour whatever the period or data. */
const TYPE_ORDER: BuildingType[] = ['warehouse', 'production', 'office', 'checkpoint', 'utility'];
const OUTDOOR_COLOR = CATEGORICAL[5];

// ECharts 6 replacement for `containLabel: true`: axis labels fit inside the grid box.
const GRID = {
  left: 8,
  right: 16,
  top: 40,
  bottom: 8,
  outerBoundsMode: 'same',
  outerBoundsContain: 'axisLabel',
};
const LEGEND = { top: 0, left: 0, itemWidth: 12, itemHeight: 8, itemGap: 16 };

type TimePoint = [string, number | null];

/** Sum per bucket of the series of buildings with the same type (+ "outdoor" as is). */
export function groupByBuildingType(
  series: BuildingSeries[],
  typeOf: (buildingId: number) => BuildingType | undefined,
): { key: BuildingType | 'outdoor'; points: TimePoint[] }[] {
  const groups = new Map<BuildingType | 'outdoor', Map<string, number | null>>();
  for (const s of series) {
    const key = s.building_id === null ? 'outdoor' : typeOf(s.building_id);
    if (!key) continue;
    const acc = groups.get(key) ?? new Map<string, number | null>();
    for (const p of s.points) {
      const prev = acc.get(p.ts) ?? null;
      acc.set(p.ts, p.value === null ? prev : (prev ?? 0) + p.value);
    }
    groups.set(key, acc);
  }
  const order: (BuildingType | 'outdoor')[] = [...TYPE_ORDER, 'outdoor'];
  return order
    .filter((k) => groups.has(k))
    .map((key) => ({ key, points: [...groups.get(key)!.entries()] }));
}

function groupColor(key: BuildingType | 'outdoor'): string {
  return key === 'outdoor' ? OUTDOOR_COLOR : CATEGORICAL[TYPE_ORDER.indexOf(key)];
}

const TYPE_PLURAL: Record<BuildingType, string> = {
  warehouse: 'Склады',
  production: 'Производство',
  office: 'Офисы',
  checkpoint: 'КПП',
  utility: 'Инженерные',
};

function groupName(key: BuildingType | 'outdoor'): string {
  return key === 'outdoor' ? 'Территория' : TYPE_PLURAL[key];
}

const timeTooltip = (unit: string, digits: number) => ({
  trigger: 'axis',
  axisPointer: { type: 'line' },
  valueFormatter: (v: unknown) => (typeof v === 'number' ? `${num(v, digits)} ${unit}` : '—'),
});

/** Storage fill of each warehouse over time, %. */
export function storageOption(series: BuildingSeries[]): EChartsCoreOption {
  return {
    grid: GRID,
    legend: LEGEND,
    tooltip: timeTooltip('%', 1),
    xAxis: { type: 'time' },
    yAxis: { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value} %' } },
    series: series.map((s, i) => ({
      name: `${s.code} · ${s.name}`,
      type: 'line',
      color: CATEGORICAL[i],
      showSymbol: false,
      data: s.points.map((p) => [p.ts, p.value]),
    })),
  };
}

/** People per building type (+ outdoors), stacked areas. */
export function occupancyOption(
  series: BuildingSeries[],
  typeOf: (id: number) => BuildingType | undefined,
): EChartsCoreOption {
  return {
    grid: GRID,
    legend: LEGEND,
    tooltip: timeTooltip('чел.', 0),
    xAxis: { type: 'time' },
    yAxis: { type: 'value', minInterval: 1 },
    series: groupByBuildingType(series, typeOf).map((g) => ({
      name: groupName(g.key),
      type: 'line',
      stack: 'people',
      color: groupColor(g.key),
      showSymbol: false,
      lineStyle: { width: 1 },
      areaStyle: { opacity: 0.55 },
      data: g.points,
    })),
  };
}

/** Average power per building type, stacked bars per bucket, kW. */
export function energyOption(
  series: BuildingSeries[],
  typeOf: (id: number) => BuildingType | undefined,
): EChartsCoreOption {
  return {
    grid: GRID,
    legend: LEGEND,
    tooltip: { ...timeTooltip('кВт', 0), axisPointer: { type: 'shadow' } },
    xAxis: { type: 'time' },
    yAxis: { type: 'value', axisLabel: { formatter: '{value} кВт' } },
    series: groupByBuildingType(series, typeOf).map((g) => ({
      name: groupName(g.key),
      type: 'bar',
      stack: 'power',
      color: groupColor(g.key),
      barMaxWidth: 28,
      // 2 px surface gap between stacked segments.
      itemStyle: { borderColor: INK.surface, borderWidth: 1, borderRadius: 0 },
      data: g.points,
    })),
  };
}

const USAGE_STATUSES = ['moving', 'loading', 'idle'] as const satisfies VehicleStatus[];
const USAGE_FIELD = { moving: 'moving_s', loading: 'loading_s', idle: 'idle_s' } as const;

/** Time per state for each vehicle, hours; sorted by utilization (best on top). */
export function vehicleUsageOption(usage: VehicleUsage[]): EChartsCoreOption {
  const rows = [...usage].sort((a, b) => a.utilization_pct - b.utilization_pct);
  return {
    grid: GRID,
    legend: LEGEND,
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (v: unknown) => (typeof v === 'number' ? `${num(v * 60, 0)} мин` : '—'),
    },
    xAxis: {
      type: 'value',
      axisLabel: { formatter: (v: number) => `${num(v, v < 1 && v > 0 ? 1 : 0)} ч` },
    },
    yAxis: {
      type: 'category',
      data: rows.map((r) => r.code),
      axisLabel: { color: INK.secondary },
    },
    series: USAGE_STATUSES.map((status) => ({
      name: vehicleStatusRu[status],
      type: 'bar',
      stack: 'time',
      color: vehicleStatusColors[status],
      barMaxWidth: 14,
      itemStyle: { borderColor: INK.surface, borderWidth: 1, borderRadius: 0 },
      data: rows.map((r) => r[USAGE_FIELD[status]] / 3600),
    })),
  };
}

/** Incident counts by type, horizontal bars sorted by count, value at the bar end. */
export function incidentTypesOption(stats: IncidentStats): EChartsCoreOption {
  const entries = Object.entries(stats.by_type)
    .filter((e): e is [keyof typeof incidentTypeRu, number] => typeof e[1] === 'number')
    .sort((a, b) => a[1] - b[1]);
  return {
    grid: { ...GRID, top: 8, right: 40 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: { type: 'value', minInterval: 1 },
    yAxis: {
      type: 'category',
      data: entries.map(([type]) => incidentTypeRu[type]),
      axisLabel: { color: INK.secondary },
    },
    series: [
      {
        name: 'Инцидентов',
        type: 'bar',
        color: CATEGORICAL[0],
        barMaxWidth: 18,
        label: { show: true, position: 'right', color: INK.secondary },
        data: entries.map(([, n]) => n),
      },
    ],
  };
}

/** Incidents by local hour of day (sim time zone on the backend). */
export function incidentHoursOption(stats: IncidentStats): EChartsCoreOption {
  return {
    grid: { ...GRID, top: 8 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: { dataIndex: number; value: number }[]) => {
        const { dataIndex: h, value } = params[0];
        return `${String(h).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00 — ${value}`;
      },
    },
    xAxis: {
      type: 'category',
      data: stats.by_hour.map((_, h) => String(h).padStart(2, '0')),
      axisLabel: { interval: 2 },
    },
    yAxis: { type: 'value', minInterval: 1 },
    series: [
      {
        name: 'Инцидентов',
        type: 'bar',
        color: CATEGORICAL[0],
        barMaxWidth: 16,
        data: stats.by_hour,
      },
    ],
  };
}
