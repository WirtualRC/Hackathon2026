import type { EChartsCoreOption } from 'echarts/core';
import type { RingBuffer } from './ringBuffer';

/** [ts, value] points from a ring buffer, limited to the last `windowMs` before `now`. */
export function sparkPoints(
  history: RingBuffer<[number, number]> | undefined,
  now: number,
  windowMs: number,
): [number, number][] {
  if (!history) return [];
  const from = now - windowMs;
  return history.toArray().filter(([ts]) => ts >= from && ts <= now);
}

/** Minimal line chart option: no axes labels, thin line with a soft area. */
export function sparklineOption(
  points: [number, number][],
  color: string,
  opts: { min?: number; max?: number; unit?: string } = {},
): EChartsCoreOption {
  return {
    animation: false,
    grid: { left: 2, right: 2, top: 4, bottom: 2 },
    xAxis: { type: 'time', show: false },
    yAxis: { type: 'value', show: false, scale: true, min: opts.min, max: opts.max },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: 'rgba(16,20,28,0.92)',
      borderColor: 'rgba(255,255,255,0.12)',
      textStyle: { color: '#e9ecef', fontSize: 11 },
      valueFormatter: (v: unknown) =>
        `${typeof v === 'number' ? v.toFixed(1) : v}${opts.unit ?? ''}`,
    },
    series: [
      {
        type: 'line',
        data: points,
        showSymbol: false,
        smooth: true,
        lineStyle: { width: 1.5, color },
        areaStyle: { color, opacity: 0.15 },
      },
    ],
  };
}
