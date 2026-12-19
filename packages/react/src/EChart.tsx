import type { ECharts } from "echarts/core";
import { type RefObject, useEffect, useRef } from "react";
import { originalText } from "./safeText.js";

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

interface Drawing {
  option: Record<string, unknown>;
  view: Record<string, unknown> | undefined;
}

function draw(chart: ECharts, { option, view }: Drawing) {
  // Lazy with a view, so that both are drawn at once.
  chart.setOption(option, { notMerge: true, lazyUpdate: view !== undefined });
  if (view) chart.setOption(view);
}

/** Minimal ECharts host: one instance per element, resized with its container, disposed on unmount. */
export function EChart({
  option,
  dark,
  onClick,
  label,
  view,
  instance,
}: {
  option: Record<string, unknown>;
  dark: boolean;
  onClick?: ((point: ChartClick) => void) | undefined;
  /** Text alternative. Screen readers then skip the text inside the drawing. */
  label?: string;
  /** Option parts merged over `option`, so that changing them keeps what was hidden in the legend. */
  view?: Record<string, unknown>;
  /** Receives the ECharts instance while it exists. */
  instance?: RefObject<ECharts | null>;
}) {
  const element = useRef<HTMLDivElement>(null);
  const own = useRef<ECharts | null>(null);
  const chart = instance ?? own;
  const latest = useRef({ option, view });
  latest.current = { option, view };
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
      draw(created, latest.current);
      created.on("click", (params) => {
        const { name, seriesName, value, data } = params as ChartClick;
        const point = { ...params, ...originalText({ name, seriesName, value, data }) };
        click.current?.(point as ChartClick);
      });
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
    if (chart.current) draw(chart.current, { option, view: latest.current.view });
  }, [option, chart]);

  useEffect(() => {
    if (view) chart.current?.setOption(view);
  }, [view, chart]);

  return (
    <div
      ref={element}
      className="tauler-chart"
      data-interactive={onClick ? "" : undefined}
      {...(label ? { role: "img", "aria-label": label } : {})}
    />
  );
}
