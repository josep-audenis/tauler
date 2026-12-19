import {
  BarChart,
  BoxplotChart,
  CandlestickChart,
  FunnelChart,
  GaugeChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  SankeyChart,
  ScatterChart,
  TreemapChart,
} from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapContinuousComponent,
} from "echarts/components";
import { init, use } from "echarts/core";
import { LabelLayout } from "echarts/features";
import { SVGRenderer } from "echarts/renderers";
import { safeText } from "./safeText.js";

let registered = false;

/**
 * Create a chart, registering what built-in widgets use on first call. Registration lives inside
 * the function, not at module level: the package declares `sideEffects: false`, so a bundler may
 * drop a module-level call when this module looks like a plain re-export.
 */
export function createChart(...args: Parameters<typeof init>): ReturnType<typeof init> {
  if (!registered) {
    use([
      LineChart,
      BarChart,
      BoxplotChart,
      PieChart,
      ScatterChart,
      GaugeChart,
      FunnelChart,
      TreemapChart,
      SankeyChart,
      HeatmapChart,
      RadarChart,
      CandlestickChart,
      GridComponent,
      TooltipComponent,
      LegendComponent,
      VisualMapContinuousComponent,
      LabelLayout,
      SVGRenderer,
    ]);
    registered = true;
  }
  const chart = init(...args);
  const setOption = chart.setOption as (...args: unknown[]) => void;
  chart.setOption = (option: unknown, ...rest: unknown[]) =>
    setOption.call(chart, safeText(option), ...rest);
  return chart;
}
