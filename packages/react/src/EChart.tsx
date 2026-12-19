import { useEffect, useRef } from "react";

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
}

/** Minimal ECharts host: one instance per element, resized with its container, disposed on unmount. */
export function EChart({
  option,
  dark,
  onClick,
  mergeSeries = false,
}: {
  option: Record<string, unknown>;
  dark: boolean;
  onClick?: ((point: ChartClick) => void) | undefined;
  /** Built-in charts use stable series IDs so updates can animate without resetting the legend. */
  mergeSeries?: boolean;
}) {
  const element = useRef<HTMLDivElement>(null);
  const update = useRef<((option: Record<string, unknown>) => void) | null>(null);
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
      const instance = createChart(el, dark ? "dark" : undefined, { renderer: "svg" });
      const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      const render = (next: Record<string, unknown>, reset: boolean) => {
        const settings = motion?.matches
          ? {
              ...next,
              animation: false,
              stateAnimation: { duration: 0 },
              ...(next.tooltip && typeof next.tooltip === "object" && !Array.isArray(next.tooltip)
                ? { tooltip: { ...next.tooltip, transitionDuration: 0 } }
                : {}),
            }
          : next;
        instance.setOption(settings, reset ? { notMerge: true } : { replaceMerge: ["series"] });
      };
      const resetMotion = () => render(latest.current, true);
      motion?.addEventListener?.("change", resetMotion);
      update.current = (next) => render(next, !mergeSeries);
      resetMotion();
      instance.on("click", (params) => click.current?.(params as ChartClick));
      // The initial observer callback fires even without a size change. Resizing then
      // cancels ECharts' first draw animation.
      const observer = new ResizeObserver(() => {
        if (
          el.clientWidth &&
          el.clientHeight &&
          (el.clientWidth !== instance.getWidth() || el.clientHeight !== instance.getHeight())
        ) {
          instance.resize({ animation: { duration: 0 } });
        }
      });
      observer.observe(el);
      cleanup = () => {
        observer.disconnect();
        motion?.removeEventListener?.("change", resetMotion);
        instance.dispose();
        update.current = null;
      };
    });
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [dark, mergeSeries]);

  useEffect(() => {
    update.current?.(option);
  }, [option]);

  return <div ref={element} className="tauler-chart" data-interactive={onClick ? "" : undefined} />;
}
