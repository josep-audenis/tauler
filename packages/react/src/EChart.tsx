import type { ECharts } from "echarts/core";
import { type RefObject, useEffect, useRef } from "react";

// ECharts is most of the bundle: load it with the first chart, so pages without charts never do.
let runtime: Promise<typeof import("./echartsRuntime.js")> | undefined;
const loadECharts = () => {
  runtime ??= import("./echartsRuntime.js");
  return runtime;
};

/** What ECharts reports for a clicked data point (the parts Tauler uses). */
export interface ChartClick {
  name?: string;
  seriesName?: string;
  value?: unknown;
  /** The data item as the option defines it; `channels` holds its category text per channel. */
  data?: unknown;
}

/** Minimal ECharts host: one instance per element, resized with its container, disposed on unmount. */
export function EChart({
  option,
  dark,
  onClick,
  label,
  instance,
}: {
  option: Record<string, unknown>;
  dark: boolean;
  onClick?: ((point: ChartClick) => void) | undefined;
  /** Text alternative. Screen readers then skip the text inside the drawing. */
  label?: string;
  /** Receives the ECharts instance while it exists. */
  instance?: RefObject<ECharts | null>;
}) {
  const element = useRef<HTMLDivElement>(null);
  const own = useRef<ECharts | null>(null);
  const chart = instance ?? own;
  const latest = useRef(option);
  latest.current = option;
  const click = useRef(onClick);
  click.current = onClick;

  useEffect(() => {
    const el = element.current;
    if (!el) return;
    let cancelled = false;
    let cleanup = () => {};
    void loadECharts().then(({ createChart }) => {
      if (cancelled) return;
      const created = createChart(el, dark ? "dark" : undefined, { renderer: "svg" });
      chart.current = created;
      created.setOption(latest.current);
      created.on("click", (params) => click.current?.(params as ChartClick));
      const observer = new ResizeObserver(() => created.resize());
      observer.observe(el);
      cleanup = () => {
        observer.disconnect();
        created.dispose();
        chart.current = null;
      };
    });
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [dark, chart]);

  useEffect(() => {
    chart.current?.setOption(option, { notMerge: true });
  }, [option, chart]);

  return (
    <div
      ref={element}
      className="tauler-chart"
      data-interactive={onClick ? "" : undefined}
      {...(label ? { role: "img", "aria-label": label } : {})}
    />
  );
}
