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
  source: unknown;
}

/** The same option without motion, for people who ask their system for less of it. */
function still(option: Record<string, unknown>) {
  const { tooltip } = option;
  return {
    ...option,
    animation: false,
    stateAnimation: { duration: 0 },
    ...(tooltip && typeof tooltip === "object" && !Array.isArray(tooltip)
      ? { tooltip: { ...tooltip, transitionDuration: 0 } }
      : {}),
  };
}

/** Minimal ECharts host: one instance per element, resized with its container, disposed on unmount. */
export function EChart({
  option,
  dark,
  onClick,
  label,
  view,
  instance,
  source,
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
  /**
   * What `option` describes, apart from its data: the widget. While it is the same object, new options
   * move the chart to the new data and keep what was hidden in the legend. Series need an `id` for that.
   */
  source?: unknown;
}) {
  const element = useRef<HTMLDivElement>(null);
  const own = useRef<ECharts | null>(null);
  const chart = instance ?? own;
  const update = useRef<(() => void) | null>(null);
  const latest = useRef<Drawing>({ option, view, source });
  latest.current = { option, view, source };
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
      const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      let drawn: unknown;
      const draw = (first: boolean) => {
        const { option, view, source } = latest.current;
        const merge = !first && source !== undefined && source === drawn;
        // An edited widget is drawn from nothing, so that a setting it no longer has is gone, but
        // without the entrance: that would replay with every letter typed in the editor.
        const edited = !first && source !== undefined && source !== drawn;
        drawn = source;
        const next = motion?.matches
          ? still(option)
          : edited
            ? { ...option, animation: false }
            : option;
        if (merge) created.setOption(next, { replaceMerge: ["series"] });
        // Lazy with a view, so that both are drawn at once.
        else created.setOption(next, { notMerge: true, lazyUpdate: view !== undefined });
        if (view) created.setOption(view);
      };
      const redraw = () => draw(true);
      chart.current = created;
      update.current = () => draw(false);
      redraw();
      motion?.addEventListener?.("change", redraw);
      created.on("click", (params) => {
        const { name, seriesName, value, data } = params as ChartClick;
        const point = { ...params, ...originalText({ name, seriesName, value, data }) };
        click.current?.(point as ChartClick);
      });
      // The observer also reports the first size: resizing then would cut the entrance short.
      const observer = new ResizeObserver(() => {
        const { clientWidth: width, clientHeight: height } = el;
        if (width && height && (width !== created.getWidth() || height !== created.getHeight()))
          created.resize({ animation: { duration: 0 } });
      });
      observer.observe(el);
      cleanup = () => {
        observer.disconnect();
        motion?.removeEventListener?.("change", redraw);
        created.dispose();
        chart.current = null;
        update.current = null;
      };
    });
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [dark, chart]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new option is what asks for an update, which reads it from the ref.
  useEffect(() => {
    update.current?.();
  }, [option]);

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
