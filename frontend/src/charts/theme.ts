import { echarts } from '../lib/echarts';

/** Name passed to <EChart theme>. Registered once, on import. */
export const CHART_THEME = 'logistics-dark';

/**
 * Categorical slots in fixed order (never cycled), dark steps validated on the app
 * surface #242424: CVD ΔE ≥ 8.4, normal-vision ΔE ≥ 19.3, contrast ≥ 3:1.
 * More than 8 series fold into OTHER_COLOR.
 */
export const CATEGORICAL = [
  '#3987e5', // blue
  '#d95926', // orange
  '#199e70', // aqua
  '#c98500', // yellow
  '#d55181', // magenta
  '#008300', // green
  '#9085e9', // violet
  '#e66767', // red
] as const;

/** "Прочие" — neutral, never a hue. */
export const OTHER_COLOR = '#6b6b6b';

export const INK = {
  primary: '#ffffff',
  secondary: '#c3c2b7',
  muted: '#898781',
  grid: '#2f2f2f',
  axis: '#3d3d3d',
  surface: '#242424',
} as const;

const axis = {
  axisLine: { lineStyle: { color: INK.axis } },
  axisTick: { show: false },
  axisLabel: { color: INK.muted, fontSize: 12 },
  splitLine: { lineStyle: { color: INK.grid, width: 1 } },
  nameTextStyle: { color: INK.muted },
};

echarts.registerTheme(CHART_THEME, {
  color: [...CATEGORICAL],
  backgroundColor: 'transparent',
  textStyle: { fontFamily: 'Inter Variable, sans-serif', color: INK.secondary },
  legend: { textStyle: { color: INK.secondary, fontSize: 12 }, icon: 'roundRect' },
  tooltip: {
    backgroundColor: 'rgba(30, 30, 30, 0.96)',
    borderColor: 'rgba(255, 255, 255, 0.10)',
    textStyle: { color: INK.primary, fontSize: 12 },
    axisPointer: { lineStyle: { color: INK.muted }, crossStyle: { color: INK.muted } },
  },
  categoryAxis: { ...axis, splitLine: { show: false } },
  valueAxis: { ...axis, axisLine: { show: false } },
  timeAxis: { ...axis, splitLine: { show: false } },
  line: { symbol: 'none', lineStyle: { width: 2 }, smooth: false },
  bar: { itemStyle: { borderRadius: 4 } },
});
