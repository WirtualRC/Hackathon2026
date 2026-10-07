import type { EChartsCoreOption } from 'echarts/core';
// ESM build: the CJS `lib/core` default export arrives as an object in Vite dev.
import ReactEChartsCore from 'echarts-for-react/esm/core';
import { echarts } from '../lib/echarts';

interface EChartProps {
  option: EChartsCoreOption;
  height?: number;
  /** Registered theme name, e.g. CHART_THEME from charts/theme.ts. */
  theme?: string;
}

/** Small ECharts wrapper on the modular build (canvas renderer). */
export function EChart({ option, height = 48, theme }: EChartProps) {
  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      theme={theme}
      notMerge
      lazyUpdate
      style={{ height, width: '100%' }}
      opts={{ renderer: 'canvas' }}
    />
  );
}
