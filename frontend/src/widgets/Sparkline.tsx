import type { EChartsCoreOption } from 'echarts/core';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import { echarts } from '../lib/echarts';

interface SparklineProps {
  option: EChartsCoreOption;
  height?: number;
}

export function Sparkline({ option, height = 48 }: SparklineProps) {
  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      notMerge
      lazyUpdate
      style={{ height, width: '100%' }}
      opts={{ renderer: 'canvas' }}
    />
  );
}
