import { BarChart, GaugeChart, LineChart, PieChart, ScatterChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import { type ECharts, init, use } from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import { useEffect, useRef } from "react";

// Register only what built-in widgets use, so bundles stay tree-shaken.
use([
  LineChart,
  BarChart,
  PieChart,
  ScatterChart,
  GaugeChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  SVGRenderer,
]);

/** What ECharts reports for a clicked data point (the parts Tauler uses). */
export interface ChartClick {
  name?: string;
  seriesName?: string;
  value?: unknown;
}

/** Minimal ECharts host: one instance per element, resized with its container, disposed on unmount. */
export function EChart({
  option,
  dark,
  onClick,
}: {
  option: Record<string, unknown>;
  dark: boolean;
  onClick?: ((point: ChartClick) => void) | undefined;
}) {
  const element = useRef<HTMLDivElement>(null);
  const chart = useRef<ECharts | null>(null);
  const latest = useRef(option);
  latest.current = option;
  const click = useRef(onClick);
  click.current = onClick;

  useEffect(() => {
    const el = element.current;
    if (!el) return;
    const instance = init(el, dark ? "dark" : undefined, { renderer: "svg" });
    chart.current = instance;
    instance.setOption(latest.current);
    instance.on("click", (params) => click.current?.(params as ChartClick));
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(el);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, [dark]);

  useEffect(() => {
    chart.current?.setOption(option, { notMerge: true });
  }, [option]);

  return <div ref={element} className="tauler-chart" data-interactive={onClick ? "" : undefined} />;
}
