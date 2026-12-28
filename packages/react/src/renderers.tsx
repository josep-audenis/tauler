import {
  type ColorRule,
  type ColorScale,
  DATE_PRESETS,
  type DatePreset,
  isoDate,
  isUnset,
  type JsonValue,
  MAX_BINS,
  matchColorRule,
  type NumberFormat,
  periodRange,
  relativeRange,
  scaleColor,
  type VariableValues,
  type Widget,
} from "@tauler/core";
import { aggregateValues, BinWidthError, type DataFrame } from "@tauler/data";
import {
  type ComponentType,
  type CSSProperties,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import {
  boxPlotOption,
  type ChartSelection,
  type ChartSize,
  candleColors,
  candlesAreThin,
  candlestickOption,
  cartesianOption,
  comboOption,
  drawnFlows,
  funnelOption,
  gaugeOption,
  heatmapOption,
  histogramOption,
  histogramRanges,
  locatePins,
  MAX_DRAWN,
  matchRegions,
  pieOption,
  pinMapOption,
  radarOption,
  readCandles,
  readFlows,
  readParts,
  regionMapOption,
  rowsWithoutNumber,
  sankeyOption,
  scatterOption,
  slices,
  sunburstOption,
  treemapOption,
  waterfallColors,
  waterfallOption,
} from "./chartOptions.js";
import { type ChartClick, EChart } from "./EChart.js";
import { formatNumber, type ResolvedTheme, textOn, type ValueLabels, valueText } from "./format.js";
import { KpiTrend } from "./KpiTrend.js";
import { MapView } from "./MapView.js";
import { builtinMaps, type LoadedMap, loadMap, type MapSources } from "./maps.js";
import { useRowWindow } from "./rowWindow.js";
import { TimelineView } from "./TimelineView.js";
import { buildTimeline } from "./timeline.js";
import { Problem } from "./widgetFrame.js";

export interface WidgetRendererProps {
  id: string;
  widget: Widget;
  /** The widget's dataset result; undefined for widgets without a dataset. Fields already checked. */
  frame: DataFrame | undefined;
  theme: ResolvedTheme;
  /** Current report variable values (resolved against defaults). */
  variables?: VariableValues;
  /** Set a report variable; null clears it. Absent where the host does not allow it. */
  setVariable?: (id: string, value: JsonValue) => void;
}

/**
 * The clicked raw value (from the frame, so numbers stay numbers) toggled into the variable's
 * current value: a list for multi-value variables, else the value or null when clicked again.
 */
export function toggledValue(
  current: JsonValue | undefined,
  clicked: JsonValue,
  multiple: boolean,
): JsonValue {
  if (multiple) {
    const list = Array.isArray(current) ? current : [];
    return list.some((v) => v === clicked) ? list.filter((v) => v !== clicked) : [...list, clicked];
  }
  return current === clicked ? null : clicked;
}

/** True when `value` is (part of) the variable's current selection. */
export function isSelected(current: JsonValue | undefined, value: unknown): boolean {
  if (isUnset(current)) return false;
  return Array.isArray(current) ? current.some((v) => v === value) : current === value;
}

/** Raw frame value whose text matches what a chart reports (category names are labels). */
function rawValue(frame: DataFrame, field: string, text: string, labels: ValueLabels): JsonValue {
  const found = frame.columns[field]?.find((v) => valueText(v, labels) === text);
  return (found === undefined ? text : found) as JsonValue;
}

/** What a widget's click sets and currently selects, or undefined when a click does nothing. */
function clickTarget({
  widget,
  variables,
  setVariable,
}: Pick<WidgetRendererProps, "widget" | "variables" | "setVariable">) {
  const click = widget.interactions?.click;
  if (!click) return undefined;
  const { variable, endVariable } = click;
  const unit = widget.encoding?.[click.channel]?.timeUnit;
  const current = variables?.[variable];
  const end = endVariable === undefined ? undefined : variables?.[endVariable];
  /** First and last value the clicked one stands for: the days of a period, else itself. */
  const range = (value: JsonValue): [JsonValue, JsonValue] =>
    (unit && periodRange(unit, value)) ?? [value, value];
  return {
    channel: click.channel,
    current,
    /** Whether the variables hold dates of a period or a range, rather than the clicked values. */
    inRange: unit !== undefined || endVariable !== undefined,
    isActive: !isUnset(current) || !isUnset(end),
    isSelected(value: JsonValue): boolean {
      const [from, to] = range(value) as [string | null, string | null];
      if (endVariable === undefined) return isSelected(current, from);
      if (from === null || to === null || (isUnset(current) && isUnset(end))) return false;
      // Any day of the period in the range: a slicer may set one that starts in the middle.
      return (
        (isUnset(current) || to >= (current as string)) && (isUnset(end) || from <= (end as string))
      );
    },
    /** Select the value, or clear the selection when it is the one selected. */
    toggle:
      setVariable &&
      ((value: JsonValue) => {
        const [from, to] = range(value);
        if (endVariable === undefined)
          return setVariable(variable, toggledValue(current, from, Array.isArray(current)));
        const clear = current === from && end === to;
        setVariable(variable, clear ? null : from);
        setVariable(endVariable, clear ? null : to);
      }),
  };
}

/** Click handler for chart widgets with an `interactions.click`, else undefined. */
function chartClick(props: WidgetRendererProps): ((point: ChartClick) => void) | undefined {
  const { widget, frame, theme } = props;
  const target = clickTarget(props);
  const field = target && widget.encoding?.[target.channel]?.field;
  const toggle = target?.toggle;
  if (!toggle || !field || !frame) return undefined;
  const { channel } = target;
  return (point) => {
    const data = point.data as
      | { channels?: Record<string, string>; children?: unknown }
      | undefined;
    const channels = data?.channels;
    // The gaps of a treemap belong to its root, which is no category.
    if (!channels && data?.children) return;
    const text = channels
      ? channels[channel]
      : channel === "series"
        ? point.seriesName
        : (point.name ?? (Array.isArray(point.value) ? String(point.value[0]) : undefined));
    if (text !== undefined) toggle(rawValue(frame, field, text, theme.labels));
  };
}

export type WidgetRenderer = ComponentType<WidgetRendererProps>;
export type WidgetRenderers = Readonly<Record<string, WidgetRenderer>>;

/** Table cells: never HTML, nested values as JSON, nulls visible. */
export function formatCell(value: unknown, format?: NumberFormat, labels?: ValueLabels): string {
  return formatNumber(value, format, labels);
}

type OptionBuilder = (
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
  size?: ChartSize,
) => Record<string, unknown>;

/** What the chart's click interaction currently selects, for dimming the rest. */
function useChartSelection({ widget, variables, theme }: WidgetRendererProps) {
  const click = widget.interactions?.click;
  const current = click && variables?.[click.variable];
  const end = click?.endVariable && variables?.[click.endVariable];
  // biome-ignore lint/correctness/useExhaustiveDependencies: of the variables, only the values the click sets matter.
  return useMemo((): ChartSelection | undefined => {
    const target = clickTarget({ widget, ...(variables ? { variables } : {}) });
    if (!target?.isActive) return undefined;
    const { channel } = target;
    if (target.inRange) return { channel, isSelected: target.isSelected };
    // Charts report categories as their labels, so compare as labels.
    const texts = new Set(
      (Array.isArray(current) ? current : [current]).map((v) => valueText(v, theme.labels)),
    );
    return { channel, isSelected: (text) => texts.has(text) };
  }, [widget, theme.labels, current, end]);
}

/** The size of the element that gets the returned ref, once it is on the page. */
function useSize() {
  const [element, ref] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState<ChartSize>();
  useLayoutEffect(() => {
    if (!element) return;
    const update = () => {
      const { clientWidth: width, clientHeight: height } = element;
      // The observer also reports the first size, which is known by then.
      setSize((s) => (s?.width === width && s.height === height ? s : { width, height }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return [ref, size] as const;
}

/** Says what a chart leaves out because there is too much to draw, if anything. */
type LimitNote = (widget: Widget, frame: DataFrame, labels: ValueLabels) => string | undefined;

const tooMany = (what: string, count: number, drawn = "the first", rest = "") =>
  count > MAX_DRAWN
    ? `Too many ${what} to draw: these are ${drawn} ${MAX_DRAWN} of ${count}${rest}`
    : undefined;

/** For charts that draw the first values of a channel, as their labels. */
const firstOf =
  (channel: string, what: string): LimitNote =>
  (widget, frame, labels) => {
    const field = widget.encoding?.[channel]?.field;
    const values = field === undefined ? [] : (frame.columns[field] ?? []);
    return tooMany(what, new Set(values.map((v) => valueText(v, labels))).size);
  };

function chartRenderer(
  build: OptionBuilder,
  limit?: LimitNote,
): ComponentType<WidgetRendererProps & { size?: ChartSize | undefined }> {
  // biome-ignore lint/correctness/noComponentHookFactories: called once per chart type at module load, never during render.
  return function ChartRenderer(props) {
    const { widget, frame, theme, size } = props;
    const selection = useChartSelection(props);
    const option = useMemo(
      () => (frame ? build(widget, frame, theme, selection, size) : {}),
      [widget, frame, theme, selection, size],
    );
    const note = useMemo(
      () => frame && limit?.(widget, frame, theme.labels),
      [widget, frame, theme.labels],
    );
    if (!frame || frame.rowCount === 0) return <p className="tauler-empty">No data</p>;
    const chart = (
      <EChart option={option} dark={theme.dark} source={widget} onClick={chartClick(props)} />
    );
    if (!note) return chart;
    return (
      <div className="tauler-noted">
        <div className="tauler-noted-chart">{chart}</div>
        <div className="tauler-map-notes">
          <span>{note}</span>
        </div>
      </div>
    );
  };
}

const firstSeries = firstOf("series", "series");
const cartesianRenderer = (kind: "line" | "area" | "bar") =>
  chartRenderer((w, f, t, s) => cartesianOption(kind, w, f, t, s), firstSeries);
export const LineChartRenderer = cartesianRenderer("line");
export const AreaChartRenderer = cartesianRenderer("area");
export const BarChartRenderer = cartesianRenderer("bar");
export const ComboChartRenderer = chartRenderer(comboOption);
export const ScatterChartRenderer = chartRenderer(scatterOption, firstSeries);
export const PieChartRenderer = chartRenderer(pieOption, (widget, frame, labels) =>
  tooMany("slices", slices(widget, frame, labels).length, "the largest", ", and the others as one"),
);
export const FunnelChartRenderer = chartRenderer(funnelOption, firstOf("category", "stages"));
export const HeatmapRenderer = chartRenderer(heatmapOption);
export const RadarChartRenderer = chartRenderer(radarOption, firstSeries);
export const GaugeRenderer = chartRenderer(gaugeOption);

const rowsText = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;

/** Under charts that need every row, which a row limit would change without a trace. */
function TruncatedNote({ frame }: { frame: DataFrame }) {
  return frame.metadata?.truncated ? (
    <span>The row limit was reached: this shows only part of the data</span>
  ) : null;
}

/** Bars over the number of rows in no range. Clicks do nothing: a range is two values, not one. */
export const HistogramRenderer: WidgetRenderer = ({ id, widget, frame, theme }) => {
  const built = useMemo(() => {
    if (!frame || frame.rowCount === 0) return undefined;
    try {
      const read = histogramRanges(widget, frame);
      return { ...read, option: histogramOption(widget, frame, theme, read) };
    } catch (error) {
      if (error instanceof BinWidthError) return error;
      throw error;
    }
  }, [widget, frame, theme]);
  if (!frame || !built) return <p className="tauler-empty">No data</p>;
  if (built instanceof BinWidthError)
    return (
      <Problem
        title="Ranges too narrow"
        issues={[
          {
            code: "BIN_WIDTH_TOO_SMALL",
            message: `Ranges of width ${built.width} are too narrow for these values (at most ${MAX_BINS} ranges). Use a larger width.`,
            path: `/widgets/${id}/options/width`,
            severity: "error",
          },
        ]}
      />
    );
  return (
    <div className="tauler-noted">
      <div className="tauler-noted-chart">
        {built.ranges.length > 0 ? (
          <EChart option={built.option} dark={theme.dark} source={widget} />
        ) : (
          <p className="tauler-empty">No row has a number to show</p>
        )}
      </div>
      <div className="tauler-map-notes">
        {built.outside > 0 && <span>{rowsText(built.outside)} without a number</span>}
        <TruncatedNote frame={frame} />
      </div>
    </div>
  );
};

const BoxPlot = chartRenderer(boxPlotOption);
const firstBoxes = firstOf("category", "categories");

/** Boxes over what they leave out. */
export const BoxPlotRenderer: WidgetRenderer = (props) => {
  const { widget, frame, theme } = props;
  if (!frame || frame.rowCount === 0) return <p className="tauler-empty">No data</p>;
  const empty = rowsWithoutNumber(widget, frame);
  const limit = firstBoxes(widget, frame, theme.labels);
  return (
    <div className="tauler-noted">
      <div className="tauler-noted-chart">
        {empty < frame.rowCount ? (
          <BoxPlot {...props} />
        ) : (
          <p className="tauler-empty">No row has a number to show</p>
        )}
      </div>
      <div className="tauler-map-notes">
        {limit && <span>{limit}</span>}
        {empty > 0 && <span>{rowsText(empty)} without a number</span>}
        <TruncatedNote frame={frame} />
      </div>
    </div>
  );
};

const Waterfall = chartRenderer(waterfallOption);
const firstSteps = firstOf("category", "steps");

/** Bars over a key and the number of rows that change nothing because they have no number. */
export const WaterfallChartRenderer: WidgetRenderer = (props) => {
  const { widget, frame, theme } = props;
  if (!frame || frame.rowCount === 0) return <p className="tauler-empty">No data</p>;
  const empty = rowsWithoutNumber(widget, frame);
  const { legend, total } = (widget.options ?? {}) as {
    legend?: { show?: boolean };
    total?: { show?: boolean };
  };
  const limit = firstSteps(widget, frame, theme.labels);
  const colors = waterfallColors(widget, theme);
  const stripes = `repeating-linear-gradient(45deg, ${theme.surface} 0 1px, ${colors.total} 1px 4px)`;
  return (
    <div className="tauler-noted">
      <div className="tauler-noted-chart">
        {empty < frame.rowCount ? (
          <Waterfall {...props} />
        ) : (
          <p className="tauler-empty">No row has a number to show</p>
        )}
      </div>
      <div className="tauler-map-notes">
        {legend?.show !== false && (
          <>
            <span className="tauler-key">
              <i style={{ borderColor: colors.rise }} /> Rise
            </span>
            <span className="tauler-key">
              <i style={{ borderColor: colors.fall, background: colors.fall }} /> Fall
            </span>
            {total?.show !== false && (
              <span className="tauler-key">
                <i style={{ borderColor: colors.total, background: stripes }} /> Total
              </span>
            )}
          </>
        )}
        {limit && <span>{limit}, and the others as one</span>}
        {empty > 0 && <span>{rowsText(empty)} without a number</span>}
        <TruncatedNote frame={frame} />
      </div>
    </div>
  );
};

/** Parts of a total over what is left out of them. Treemaps `fill` every level, and need no size. */
const partsRenderer = (build: OptionBuilder, fill: boolean): WidgetRenderer => {
  const Chart = chartRenderer(build);
  // biome-ignore lint/correctness/noComponentHookFactories: called once per chart type at module load, never during render.
  return function PartsRenderer(props) {
    const { widget, frame, theme } = props;
    const read = useMemo(
      () => frame && readParts(widget, frame, theme.labels, fill),
      [widget, frame, theme.labels],
    );
    const [chart, size] = useSize();
    if (!frame || !read || frame.rowCount === 0) return <p className="tauler-empty">No data</p>;
    const limit = tooMany("parts", read.count, "the largest", ", and the others together");
    return (
      <div className="tauler-noted">
        <div ref={chart} className="tauler-noted-chart">
          {read.count > 0 ? (
            <Chart {...props} size={fill ? undefined : size} />
          ) : (
            <p className="tauler-empty">No part has a total above zero</p>
          )}
        </div>
        <div className="tauler-map-notes">
          {limit && <span>{limit}</span>}
          {read.unnumbered > 0 && <span>{rowsText(read.unnumbered)} without a number</span>}
          {read.without > 0 && (
            <span>
              {read.without} {read.without === 1 ? "part" : "parts"} with a total of zero or less
            </span>
          )}
          <TruncatedNote frame={frame} />
        </div>
      </div>
    );
  };
};

export const TreemapRenderer = partsRenderer(treemapOption, true);
export const SunburstRenderer = partsRenderer(sunburstOption, false);

const Sankey = chartRenderer(sankeyOption);

/** Places of a loop named before "…". */
const LOOP_SHOWN = 6;

/** Flows over what they leave out, or the loop that cannot be drawn. */
export const SankeyRenderer: WidgetRenderer = (props) => {
  const { id, widget, frame, theme } = props;
  const read = useMemo(
    () => frame && readFlows(widget, frame, theme.labels),
    [widget, frame, theme.labels],
  );
  const [chart, size] = useSize();
  if (!frame || !read || frame.rowCount === 0) return <p className="tauler-empty">No data</p>;
  const { flows, loop } = read;
  if (loop) {
    const named =
      loop.length > LOOP_SHOWN ? [...loop.slice(0, LOOP_SHOWN - 1), "…", loop.at(-1)] : loop;
    return (
      <Problem
        title="Flows go in a circle"
        issues={[
          {
            code: "CIRCULAR_FLOW",
            message: `A sankey diagram cannot draw flows that come back to where they started: ${named.join(" → ")}. Filter one of them out, or give the place a different name in each step.`,
            path: `/widgets/${id}/encoding`,
            severity: "error",
          },
        ]}
      />
    );
  }
  const drawn = drawnFlows(flows).length;
  return (
    <div className="tauler-noted">
      <div ref={chart} className="tauler-noted-chart">
        {drawn > 0 ? (
          <Sankey {...props} size={size} />
        ) : (
          <p className="tauler-empty">No flow has a total above zero</p>
        )}
      </div>
      <div className="tauler-map-notes">
        {drawn < flows.length && (
          <span>
            Too many flows to draw: these are the {drawn} largest of {flows.length}
          </span>
        )}
        {read.unnumbered > 0 && <span>{rowsText(read.unnumbered)} without a number</span>}
        {read.still > 0 && <span>{rowsText(read.still)} from a place to itself</span>}
        {read.without > 0 && (
          <span>
            {read.without} {read.without === 1 ? "flow" : "flows"} with a total of zero or less
          </span>
        )}
        <TruncatedNote frame={frame} />
      </div>
    </div>
  );
};

const Candles = chartRenderer((w, f, t, s) => candlestickOption(w, f, t, s));
const ThinCandles = chartRenderer((w, f, t, s) => candlestickOption(w, f, t, s, true));

/** Candles over a key and the number of rows that are none. */
export const CandlestickChartRenderer: WidgetRenderer = (props) => {
  const { widget, frame, theme } = props;
  const read = useMemo(() => frame && readCandles(widget, frame), [widget, frame]);
  const [element, size] = useSize();
  if (!frame || !read || frame.rowCount === 0) return <p className="tauler-empty">No data</p>;
  const { legend } = (widget.options ?? {}) as { legend?: { show?: boolean } };
  const { rise, fall } = candleColors(widget, theme);
  const thin = candlesAreThin(read.candles.length, size?.width ?? 0);
  const Chart = thin ? ThinCandles : Candles;
  return (
    <div ref={element} className="tauler-noted">
      <div className="tauler-noted-chart">
        {read.candles.length > 0 ? (
          <Chart {...props} />
        ) : (
          <p className="tauler-empty">No row has a date and four prices to show</p>
        )}
      </div>
      <div className="tauler-map-notes">
        {thin && <span>Too many candles for this width to show which rise and which fall</span>}
        {!thin && legend?.show !== false && (
          <>
            <span className="tauler-key">
              <i style={{ borderColor: rise }} /> Rise
            </span>
            <span className="tauler-key">
              <i style={{ borderColor: fall, background: fall }} /> Fall
            </span>
          </>
        )}
        {read.undated > 0 && <span>{rowsText(read.undated)} without a date that can be read</span>}
        {read.incomplete > 0 && <span>{rowsText(read.incomplete)} without all four prices</span>}
        {read.inconsistent > 0 && (
          <span>{rowsText(read.inconsistent)} with prices outside the lowest and highest</span>
        )}
      </div>
    </div>
  );
};

/** Load the map a widget names: undefined while loading, an Error when it cannot be shown. */
function useMap(maps: MapSources, name: string): LoadedMap | Error | undefined {
  // hasOwn: a document may name a map "constructor".
  const source = Object.hasOwn(maps, name) ? maps[name] : undefined;
  const [state, setState] = useState<{ source: typeof source; map: LoadedMap | Error }>();
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    loadMap(source).then(
      (map) => cancelled || setState({ source, map }),
      (e) => cancelled || setState({ source, map: e instanceof Error ? e : new Error(String(e)) }),
    );
    return () => {
      cancelled = true;
    };
  }, [source]);
  if (!source)
    return new Error(`There is no map "${name}". Available: ${Object.keys(maps).join(", ")}.`);
  return state?.source === source ? state.map : undefined;
}

/** Locations listed under a map before "N more". */
const UNMATCHED_SHOWN = 50;

type MapBuilder = (
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  map: LoadedMap,
  selection?: ChartSelection,
) => { option: Record<string, unknown>; notes: ReactNode };

const regionMap: MapBuilder = (widget, frame, theme, map, selection) => {
  const { legend } = (widget.options ?? {}) as { legend?: { show?: boolean } };
  const unmatched = [
    ...new Set(
      matchRegions(widget, frame, map).unmatched.map((v) =>
        valueText(v === "" ? null : v, theme.labels),
      ),
    ),
  ];
  return {
    option: regionMapOption(widget, frame, theme, map, selection),
    notes: (
      <>
        {legend?.show !== false && <span className="tauler-map-nodata">No data</span>}
        {unmatched.length > 0 && (
          <details>
            <summary>{unmatched.length} not on the map</summary>
            <ul>
              {unmatched.slice(0, UNMATCHED_SHOWN).map((text) => (
                <li key={text}>{text}</li>
              ))}
              {unmatched.length > UNMATCHED_SHOWN && (
                <li>{unmatched.length - UNMATCHED_SHOWN} more</li>
              )}
            </ul>
          </details>
        )}
      </>
    ),
  };
};

const firstGroups = firstOf("series", "groups");

const pinMap: MapBuilder = (widget, frame, theme, map, selection) => {
  const { invalid, outside } = locatePins(widget, frame, map);
  const limit = firstGroups(widget, frame, theme.labels);
  return {
    option: pinMapOption(widget, frame, theme, map, selection),
    notes: (
      <>
        {limit && <span>{limit}</span>}
        {invalid > 0 && <span>{rowsText(invalid)} without valid coordinates</span>}
        {outside > 0 && <span>{rowsText(outside)} outside the map</span>}
      </>
    ),
  };
};

function mapRenderer(build: MapBuilder, maps: MapSources): WidgetRenderer {
  // biome-ignore lint/correctness/noComponentHookFactories: called once per set of maps, never during render.
  return function MapRenderer(props) {
    const { id, widget, frame, theme } = props;
    const { map: name } = (widget.options ?? {}) as { map?: string };
    const map = useMap(maps, name ?? "world");
    const selection = useChartSelection(props);
    const built = useMemo(
      () =>
        frame && map && !(map instanceof Error)
          ? build(widget, frame, theme, map, selection)
          : undefined,
      [widget, frame, theme, map, selection],
    );
    if (!frame || frame.rowCount === 0) return <p className="tauler-empty">No data</p>;
    if (map instanceof Error)
      return (
        <Problem
          title="Map unavailable"
          issues={[
            {
              code: "MAP_UNAVAILABLE",
              message: map.message,
              path: `/widgets/${id}${name ? "/options/map" : ""}`,
              severity: "error",
            },
          ]}
        />
      );
    if (!map || !built)
      return (
        <div className="tauler-loading" aria-busy="true">
          Loading…
        </div>
      );
    const click = chartClick(props);
    return (
      <MapView
        // Another map starts unzoomed.
        key={map.id}
        {...built}
        widget={widget}
        map={map}
        dark={theme.dark}
        // Regions without data have no value to set.
        onClick={click && ((p) => (p.data as { channels?: unknown })?.channels && click(p))}
      />
    );
  };
}

/**
 * Renderers of the map widgets for these maps. To add maps or replace the built-in one, spread
 * them over `builtinRenderers`. Call it once, outside components: each call makes new renderers.
 */
export function mapRenderers(maps: MapSources = builtinMaps): WidgetRenderers {
  return { "region-map": mapRenderer(regionMap, maps), "pin-map": mapRenderer(pinMap, maps) };
}

interface KpiOptions {
  aggregate?: Parameters<typeof aggregateValues>[1];
  value?: {
    format?: NumberFormat;
    color?: string;
    fontSize?: number;
    align?: "left" | "center" | "right";
  };
  label?: { show?: boolean; text?: string; color?: string };
  conditionalColors?: ColorRule[];
  comparison?: { period?: ComparisonPeriod; target?: number; higherIsBetter?: boolean };
}

export type ComparisonPeriod = "month" | "quarter" | "year";
const MONTHS: Record<ComparisonPeriod, number> = { month: 1, quarter: 3, year: 12 };

/**
 * Date windows [start, end) for "this period so far" and the same span of the previous period,
 * in the viewer's local calendar. The previous window never runs past the current period's start.
 */
export function periodWindows(
  period: ComparisonPeriod,
  today = new Date(),
): { current: [string, string]; previous: [string, string] } {
  const y = today.getFullYear();
  const m = today.getMonth();
  const startMonth = period === "year" ? 0 : period === "quarter" ? m - (m % 3) : m;
  const start = new Date(y, startMonth, 1);
  const prevStart = new Date(y, startMonth - MONTHS[period], 1);
  const midnight = new Date(y, m, today.getDate());
  const elapsed = Math.round((midnight.getTime() - start.getTime()) / 86_400_000);
  const prevEnd = new Date(prevStart.getFullYear(), prevStart.getMonth(), 1 + elapsed + 1);
  const iso = (d: Date) => isoDate(d.getFullYear(), d.getMonth(), d.getDate());
  return {
    current: [iso(start), isoDate(y, m, today.getDate() + 1)],
    previous: [iso(prevStart), iso(prevEnd < start ? prevEnd : start)],
  };
}

/** "▲ 12.5% vs last quarter": percent change, or the plain difference when the base is 0. */
function KpiChange(props: {
  value: unknown;
  base: unknown;
  versus: string;
  higherIsBetter: boolean;
  format: NumberFormat | undefined;
  title?: string;
}) {
  const { value, base } = props;
  if (typeof value !== "number" || typeof base !== "number") return null;
  const diff = value - base;
  const amount =
    base !== 0
      ? formatNumber(Math.abs(diff / base), { style: "percent", decimals: 1 })
      : formatNumber(Math.abs(diff), props.format);
  const tone = diff === 0 ? "" : diff > 0 === props.higherIsBetter ? " tauler-good" : " tauler-bad";
  return (
    <span className={`tauler-kpi-change${tone}`} title={props.title}>
      {diff > 0 ? "▲" : diff < 0 ? "▼" : "="} {amount} {props.versus}
    </span>
  );
}

export const KpiRenderer: WidgetRenderer = ({ widget, frame }) => {
  const options = (widget.options ?? {}) as KpiOptions;
  const field = widget.encoding?.value?.field ?? "";
  const aggregate = options.aggregate ?? "sum";
  const values = frame?.columns[field] ?? [];
  const dateField = widget.encoding?.date?.field;
  const dates = dateField ? frame?.columns[dateField] : undefined;
  const period = dateField ? options.comparison?.period : undefined;
  const windows = period ? periodWindows(period) : undefined;
  const within = ([start, end]: [string, string]) => {
    return values.filter((_, i) => {
      const d = dates?.[i];
      if (typeof d !== "string") return false;
      const day = d.slice(0, 10);
      return day >= start && day < end;
    });
  };
  const value = aggregateValues(windows ? within(windows.current) : values, aggregate);
  const higherIsBetter = options.comparison?.higherIsBetter !== false;
  const target = options.comparison?.target;
  const colour = matchColorRule(value, options.conditionalColors) ?? options.value?.color;
  const align = options.value?.align ?? "left";
  const valueStyle: CSSProperties = {
    ...(colour ? { color: colour } : {}),
    ...(options.value?.fontSize ? { fontSize: options.value.fontSize } : {}),
  };
  return (
    <div className="tauler-metric" data-align={align}>
      <div
        className="tauler-kpi"
        style={{
          alignItems: { left: "flex-start", center: "center", right: "flex-end" }[align],
          textAlign: align,
        }}
      >
        <span key={String(value)} className="tauler-kpi-value" style={valueStyle}>
          {formatNumber(value, options.value?.format)}
        </span>
        {options.label?.show !== false && (
          <span
            className="tauler-kpi-label"
            style={options.label?.color ? { color: options.label.color } : undefined}
          >
            {options.label?.text ?? widget.encoding?.value?.title ?? `${aggregate} of ${field}`}
          </span>
        )}
        {period && windows && (
          <KpiChange
            value={value}
            base={aggregateValues(within(windows.previous), aggregate)}
            versus={`vs last ${period}`}
            higherIsBetter={higherIsBetter}
            format={options.value?.format}
            title={`This ${period} so far, compared with the same days of the previous ${period} (from ${windows.previous[0]}).`}
          />
        )}
        {target !== undefined && (
          <KpiChange
            value={value}
            base={target}
            versus="vs target"
            higherIsBetter={higherIsBetter}
            format={options.value?.format}
          />
        )}
      </div>
      {dates && (
        <KpiTrend
          dates={dates}
          values={values}
          aggregate={aggregate}
          start={windows?.current[0]}
          end={windows?.current[1]}
          format={options.value?.format}
          label={widget.title || options.label?.text || field}
        />
      )}
    </div>
  );
};

/** Rows rendered before "N more". shortcut: no virtualization; add it when tables need thousands of rows. */
export const TABLE_DEFAULT_MAX_ROWS = 200;

interface TableOptions {
  columns?: string[];
  maxRows?: number;
  pageSize?: number;
  grid?: {
    density?: "compact" | "normal" | "comfortable";
    striped?: boolean;
    gridlines?: boolean;
    fontSize?: number;
  };
  header?: { background?: string; color?: string; bold?: boolean };
  numberFormat?: NumberFormat;
  columnFormats?: Record<string, NumberFormat>;
  conditionalColors?: Record<string, ColorRule[]>;
  colorScales?: Record<string, ColorScale>;
}

function numericRange(values: readonly unknown[] | undefined) {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const v of values ?? []) {
    if (typeof v === "number" && Number.isFinite(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  return { min, max };
}

type TableSort = { column: string; direction: "asc" | "desc" } | undefined;

/** Stable, local ordering for a rendered table. It never changes the dataset or its transforms. */
function sortedRows(frame: DataFrame | undefined, sort: TableSort): number[] {
  if (!frame || !sort) return [];
  const rows = Array.from({ length: frame.rowCount }, (_, index) => index);
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const factor = sort.direction === "asc" ? 1 : -1;
  return rows.sort((left, right) => {
    const a = frame.columns[sort.column]?.[left];
    const b = frame.columns[sort.column]?.[right];
    // Empty values follow real values in both directions, which makes scan order predictable.
    if (a === null || a === undefined) return b === null || b === undefined ? left - right : 1;
    if (b === null || b === undefined) return -1;
    const compared =
      typeof a === "number" && typeof b === "number"
        ? a - b
        : collator.compare(valueText(a), valueText(b));
    return compared === 0 ? left - right : compared * factor;
  });
}

function SortMark({ direction }: { direction: "asc" | "desc" | undefined }) {
  return (
    <svg className="tauler-sort-mark" aria-hidden="true" viewBox="0 0 12 12">
      <path className={direction === "asc" ? "tauler-sort-active" : undefined} d="m3 5 3-3 3 3" />
      <path className={direction === "desc" ? "tauler-sort-active" : undefined} d="m3 7 3 3 3-3" />
    </svg>
  );
}

export const TableRenderer = ({
  widget,
  frame,
  theme,
  variables,
  setVariable,
  sortable = true,
}: WidgetRendererProps & { sortable?: boolean }) => {
  const options = (widget.options ?? {}) as TableOptions;
  const { pageSize } = options;
  const total = Math.min(
    frame?.rowCount ?? 0,
    options.maxRows ?? (pageSize ? Number.POSITIVE_INFINITY : TABLE_DEFAULT_MAX_ROWS),
  );
  const [chosenPage, setPage] = useState(0);
  const pages = pageSize ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  const page = Math.min(chosenPage, pages - 1);
  const first = page * (pageSize ?? 0);
  const shown = Math.min(pageSize ?? total, total - first);
  const partial = pages > 1;
  const [sort, setSort] = useState<TableSort>();
  const ordered = useMemo(() => sortedRows(frame, sort), [frame, sort]);
  const rows = useRowWindow(shown);
  if (!frame) return null;
  const target = clickTarget({
    widget,
    ...(variables ? { variables } : {}),
    ...(setVariable ? { setVariable } : {}),
  });
  // For tables the click "channel" is a column name.
  const clicked = target?.toggle && frame.columns[target.channel];
  const ranges = Object.fromEntries(
    Object.keys(options.colorScales ?? {}).map((c) => [c, numericRange(frame.columns[c])]),
  );
  const columns = options.columns ?? frame.fields.map((f) => f.name);
  const toggleSort = (column: string) => {
    setPage(0);
    setSort((current) =>
      current?.column !== column
        ? { column, direction: "asc" }
        : current.direction === "asc"
          ? { column, direction: "desc" }
          : undefined,
    );
  };
  // Keeps the scroll height of the rows not rendered.
  const spacer = (height: number) =>
    height > 0 && (
      // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a layout-only row, never focusable; hidden so it is not read as an empty row.
      <tr aria-hidden="true" className="tauler-spacer">
        <td colSpan={columns.length} style={{ height, padding: 0, border: 0 }} />
      </tr>
    );
  const numeric = new Set(
    frame.fields.filter((f) => f.type === "integer" || f.type === "number").map((f) => f.name),
  );
  const grid = options.grid ?? {};
  const headerStyle: CSSProperties = {
    ...(options.header?.background ? { background: options.header.background } : {}),
    ...(options.header?.color ? { color: options.header.color } : {}),
    ...(options.header?.bold === false ? { fontWeight: 400 } : {}),
  };
  return (
    <div className="tauler-table-wrap" ref={rows.ref}>
      <table
        className="tauler-table"
        aria-rowcount={rows.virtual || partial ? total + 1 : undefined}
        data-density={grid.density ?? "normal"}
        data-striped={grid.striped ? "" : undefined}
        data-gridlines={grid.gridlines === false ? "off" : undefined}
        style={grid.fontSize ? { fontSize: grid.fontSize } : undefined}
      >
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c}
                scope="col"
                className={numeric.has(c) ? "tauler-num" : undefined}
                style={headerStyle}
                aria-sort={
                  !sortable
                    ? undefined
                    : sort?.column === c
                      ? sort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                }
              >
                {sortable ? (
                  <button
                    type="button"
                    className="tauler-sort-button"
                    aria-label={
                      sort?.column === c && sort.direction === "desc"
                        ? `Restore source order for ${c}`
                        : `Sort ${c} ${sort?.column === c ? "descending" : "ascending"}`
                    }
                    onClick={() => toggleSort(c)}
                  >
                    <span>{c}</span>
                    <SortMark direction={sort?.column === c ? sort.direction : undefined} />
                  </button>
                ) : (
                  c
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spacer(rows.before)}
          {Array.from({ length: rows.end - rows.start }, (_, i) => {
            const sortedRow = first + rows.start + i;
            const row = ordered[sortedRow] ?? sortedRow;
            const key = clicked?.[row] as JsonValue | undefined;
            const select = key === undefined ? undefined : () => target?.toggle?.(key);
            return (
              <tr
                key={row}
                aria-rowindex={rows.virtual || partial ? sortedRow + 2 : undefined}
                className={
                  [select && "tauler-clickable", sortedRow % 2 === 1 && "tauler-stripe"]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                aria-selected={key === undefined ? undefined : target?.isSelected(key)}
                tabIndex={select ? 0 : undefined}
                onClick={select}
                onKeyDown={
                  select
                    ? (e) => {
                        if (e.key !== "Enter" && e.key !== " ") return;
                        e.preventDefault();
                        select();
                      }
                    : undefined
                }
              >
                {columns.map((c) => {
                  const value = frame.columns[c]?.[row];
                  const colour = matchColorRule(value, options.conditionalColors?.[c]);
                  const scale = options.colorScales?.[c];
                  const range = ranges[c];
                  const background = scale && range ? scaleColor(value, scale, range) : undefined;
                  return (
                    <td
                      key={c}
                      className={numeric.has(c) ? "tauler-num" : undefined}
                      style={
                        colour || background
                          ? {
                              color: colour ?? (background ? textOn(background) : undefined),
                              ...(background ? { background } : {}),
                            }
                          : undefined
                      }
                    >
                      {formatNumber(
                        value,
                        options.columnFormats?.[c] ??
                          (numeric.has(c) ? options.numberFormat : undefined),
                        theme.labels,
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {spacer(rows.after)}
        </tbody>
      </table>
      {partial && (
        <nav className="tauler-pager" aria-label="Table pages">
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span aria-live="polite">
            {first + 1}–{first + shown} of {total}
          </span>
          <button type="button" disabled={page === pages - 1} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </nav>
      )}
      {frame.rowCount > total && <p className="tauler-more">{frame.rowCount - total} more rows</p>}
    </div>
  );
};

/** One bar per row between two dates. The document's order is kept: sort the dataset to change it. */
export const TimelineRenderer: WidgetRenderer = (props) => {
  const { widget, frame, theme } = props;
  // The start of today: everything left of it has ended.
  const today = new Date().setHours(0, 0, 0, 0);
  const timeline = useMemo(
    () => frame && buildTimeline(widget, frame, theme, today),
    [widget, frame, theme, today],
  );
  if (!frame || !timeline || frame.rowCount === 0) return <p className="tauler-empty">No data</p>;
  const target = clickTarget(props);
  const column = target && frame.columns[widget.encoding?.[target.channel]?.field ?? ""];
  return (
    <TimelineView
      widget={widget}
      timeline={timeline}
      isSelected={
        column && target.isActive ? (r) => target.isSelected(column[r] as JsonValue) : undefined
      }
      onSelect={
        column && target.toggle ? (row) => target.toggle?.(column[row] as JsonValue) : undefined
      }
    />
  );
};

interface MatrixOptions {
  aggregate?: Parameters<typeof aggregateValues>[1];
  format?: NumberFormat;
  totals?: boolean;
  maxRows?: number;
  colorScale?: ColorScale;
}

export interface Pivot {
  rows: JsonValue[];
  /** Column values; a single `null` key when there is no columns field. */
  columns: JsonValue[];
  cell(row: JsonValue, column: JsonValue): unknown;
  rowTotal(row: JsonValue): unknown;
  columnTotal(column: JsonValue): unknown;
  total: unknown;
}

/**
 * Aggregate `values` by distinct `rows` (and `columns`) values. Totals aggregate the raw values,
 * not the cells, so averages and counts stay right.
 */
export function pivot(
  frame: DataFrame,
  rowsField: string,
  columnsField: string | undefined,
  valuesField: string,
  operation: Parameters<typeof aggregateValues>[1] = "sum",
): Pivot {
  const rowCol = frame.columns[rowsField] ?? [];
  const colCol = columnsField ? (frame.columns[columnsField] ?? []) : [];
  const valCol = frame.columns[valuesField] ?? [];
  const key = (v: unknown) => `${typeof v}:${String(v)}`;
  const groups = new Map<string, unknown[]>();
  const add = (k: string, v: unknown) => {
    const list = groups.get(k);
    if (list) list.push(v);
    else groups.set(k, [v]);
  };
  for (let i = 0; i < frame.rowCount; i++) {
    const r = key(rowCol[i] ?? null);
    const c = key(columnsField ? (colCol[i] ?? null) : null);
    add(`${r}|${c}`, valCol[i]);
    add(`${r}|*`, valCol[i]);
    add(`*|${c}`, valCol[i]);
    add("*|*", valCol[i]);
  }
  const value = (k: string) => {
    const list = groups.get(k);
    return list ? aggregateValues(list, operation) : null;
  };
  return {
    rows: distinctValues(rowCol, true),
    columns: columnsField ? distinctValues(colCol, true) : [null],
    cell: (r, c) => value(`${key(r)}|${key(c)}`),
    rowTotal: (r) => value(`${key(r)}|*`),
    columnTotal: (c) => value(`*|${key(c)}`),
    total: value("*|*"),
  };
}

/** Pivot table. Row headers set the click variable when the click channel is `rows`. */
export const MatrixRenderer: WidgetRenderer = (props) => {
  const { widget, frame, theme } = props;
  if (!frame) return null;
  const o = (widget.options ?? {}) as MatrixOptions;
  const enc = widget.encoding ?? {};
  const rowsField = enc.rows?.field ?? "";
  const columnsField = enc.columns?.field;
  const valuesField = enc.values?.field ?? "";
  const p = pivot(frame, rowsField, columnsField, valuesField, o.aggregate);
  const totals = o.totals !== false;
  const shown = p.rows.slice(0, o.maxRows ?? TABLE_DEFAULT_MAX_ROWS);
  const cells = shown.flatMap((r) => p.columns.map((c) => p.cell(r, c)));
  const range = o.colorScale ? numericRange(cells) : undefined;
  const target = clickTarget(props);
  const toggle = target?.channel === "rows" ? target.toggle : undefined;
  const fmt = (v: unknown) => formatNumber(v, o.format);
  const multiColumn = columnsField !== undefined;
  return (
    <div className="tauler-table-wrap">
      <table className="tauler-table tauler-matrix">
        <thead>
          <tr>
            <th scope="col">{enc.rows?.title ?? rowsField}</th>
            {p.columns.map((c) => (
              <th key={String(c)} scope="col" className="tauler-num">
                {multiColumn ? valueText(c, theme.labels) : (enc.values?.title ?? valuesField)}
              </th>
            ))}
            {totals && multiColumn && (
              <th scope="col" className="tauler-num">
                Total
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => {
            const select = toggle && (() => toggle(r));
            return (
              <tr key={String(r)} aria-selected={select ? target?.isSelected(r) : undefined}>
                <th scope="row">
                  {select ? (
                    <button type="button" className="tauler-matrix-row" onClick={select}>
                      {valueText(r, theme.labels)}
                    </button>
                  ) : (
                    valueText(r, theme.labels)
                  )}
                </th>
                {p.columns.map((c) => {
                  const v = p.cell(r, c);
                  const background =
                    o.colorScale && range ? scaleColor(v, o.colorScale, range) : undefined;
                  return (
                    <td
                      key={String(c)}
                      className="tauler-num"
                      style={background ? { background, color: textOn(background) } : undefined}
                    >
                      {fmt(v)}
                    </td>
                  );
                })}
                {totals && multiColumn && (
                  <td className="tauler-num tauler-total">{fmt(p.rowTotal(r))}</td>
                )}
              </tr>
            );
          })}
        </tbody>
        {totals && (
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              {p.columns.map((c) => (
                <td key={String(c)} className="tauler-num tauler-total">
                  {fmt(p.columnTotal(c))}
                </td>
              ))}
              {multiColumn && <td className="tauler-num tauler-total">{fmt(p.total)}</td>}
            </tr>
          </tfoot>
        )}
      </table>
      {p.rows.length > shown.length && (
        <p className="tauler-more">{p.rows.length - shown.length} more rows</p>
      )}
    </div>
  );
};

interface TextOptions {
  content?: string;
  fontSize?: number;
  color?: string;
  align?: "left" | "center" | "right";
  bold?: boolean;
  markdown?: boolean;
}

// The parser loads on first use, so dashboards without Markdown do not pay for it.
const Markdown = lazy(async () => {
  const { renderMarkdown } = await import("./markdown.js");
  return { default: ({ text }: { text: string }) => <>{renderMarkdown(text)}</> };
});

/** Plain text or Markdown, built as React elements: documents cannot inject markup. */
export const TextRenderer: WidgetRenderer = ({ widget }) => {
  const o = (widget.options ?? {}) as TextOptions;
  const style: CSSProperties = {
    ...(o.fontSize ? { fontSize: o.fontSize } : {}),
    ...(o.color ? { color: o.color } : {}),
    ...(o.align ? { textAlign: o.align } : {}),
    ...(o.bold ? { fontWeight: 600 } : {}),
  };
  const text = String(o.content ?? "");
  if (o.markdown)
    return (
      <div className="tauler-text tauler-markdown" style={style}>
        <Suspense fallback={text}>
          <Markdown text={text} />
        </Suspense>
      </div>
    );
  return (
    <p className="tauler-text" style={style}>
      {text}
    </p>
  );
};

interface SlicerOptions {
  variable?: string;
  style?: "list" | "dropdown" | "buttons" | "date-range" | "number-range";
  endVariable?: string;
  showAll?: boolean;
  showCounts?: boolean;
  presets?: boolean;
}

/** Rows per distinct value, keyed like distinctValues. */
function valueCounts(values: readonly unknown[] | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  for (const v of values ?? []) {
    const key = `${typeof v}:${String(v)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Distinct values of a column, sorted (numbers numerically, the rest as text); nulls only if asked. */
function distinctValues(values: readonly unknown[] | undefined, keepNull = false): JsonValue[] {
  const seen = new Map<string, JsonValue>();
  for (const v of values ?? []) {
    if (v === undefined || typeof v === "object") {
      if (keepNull && (v === null || v === undefined)) seen.set("null", null);
      continue;
    }
    seen.set(`${typeof v}:${String(v)}`, v as JsonValue);
  }
  return [...seen.values()].sort((a, b) =>
    typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)),
  );
}

/**
 * Sets a report variable from a dataset field's distinct values. Multi-value variables (the
 * current value is a list) toggle values; single ones replace. "All" clears the selection.
 */
export const SlicerRenderer: WidgetRenderer = ({
  widget,
  frame,
  theme,
  variables,
  setVariable,
}) => {
  const o = (widget.options ?? {}) as SlicerOptions;
  const variable = o.variable;
  if (!variable) return <p className="tauler-empty tauler-incomplete">Choose a variable</p>;
  const current = variables?.[variable];
  const multiple = Array.isArray(current);
  const field = widget.encoding?.field?.field;
  // "No value" can be an item of a list; on its own it means that nothing is picked.
  const values =
    field && frame
      ? distinctValues(frame.columns[field], multiple).sort(
          (a, b) => Number(a === null) - Number(b === null),
        )
      : [];
  const label = widget.title || variable;
  const set = (value: JsonValue) => setVariable?.(variable, value);
  const pick = (value: JsonValue) => set(toggledValue(current, value, multiple));
  const showAll = o.showAll !== false;
  const disabled = !setVariable;
  const counts = o.showCounts && field && frame ? valueCounts(frame.columns[field]) : undefined;
  const text = (v: JsonValue) => {
    const n = counts?.get(`${typeof v}:${String(v)}`);
    const name = valueText(v === "" ? null : v, theme.labels);
    return n === undefined ? name : `${name} (${n})`;
  };

  if (o.style === "date-range") {
    const end = o.endVariable;
    const input = (id: string, which: string) => {
      const value = variables?.[id];
      return (
        <label>
          <span>{which}</span>
          <input
            type="date"
            aria-label={`${label}: ${which.toLowerCase()}`}
            disabled={disabled}
            value={typeof value === "string" ? value.slice(0, 10) : ""}
            onChange={(e) => setVariable?.(id, e.currentTarget.value || null)}
          />
        </label>
      );
    };
    const from = variables?.[variable];
    const to = end ? variables?.[end] : undefined;
    const active = (Object.keys(DATE_PRESETS) as DatePreset[]).find((p) => {
      const [a, b] = relativeRange(p);
      return from === a && (!end || to === b);
    });
    return (
      <fieldset className="tauler-slicer tauler-slicer-range" aria-label={label}>
        {o.presets && (
          <select
            className="tauler-slicer-select"
            aria-label={`${label}: period`}
            disabled={disabled}
            value={active ?? ""}
            onChange={(e) => {
              const preset = e.currentTarget.value as DatePreset | "";
              const [a, b] = preset ? relativeRange(preset) : [null, null];
              setVariable?.(variable, a);
              if (end) setVariable?.(end, b);
            }}
          >
            <option value="">{active || isUnset(from) ? "All dates" : "Custom"}</option>
            {(Object.entries(DATE_PRESETS) as [DatePreset, string][]).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
        {input(variable, "From")}
        {end ? (
          input(end, "To")
        ) : (
          <span className="tauler-empty tauler-incomplete">Choose an end variable</span>
        )}
      </fieldset>
    );
  }

  if (o.style === "number-range") {
    const end = o.endVariable;
    const range = field && frame ? numericRange(frame.columns[field]) : undefined;
    const input = (id: string, which: string, hint: number | undefined) => {
      const value = variables?.[id];
      return (
        <label>
          <span>{which}</span>
          <input
            type="number"
            aria-label={`${label}: ${which.toLowerCase()}`}
            disabled={disabled}
            placeholder={hint !== undefined && Number.isFinite(hint) ? String(hint) : undefined}
            defaultValue={typeof value === "number" ? String(value) : ""}
            key={String(value)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            onBlur={(e) => {
              const n = e.currentTarget.valueAsNumber;
              const next = Number.isFinite(n) ? n : null;
              if (next !== (value ?? null)) setVariable?.(id, next);
            }}
          />
        </label>
      );
    };
    return (
      <fieldset className="tauler-slicer tauler-slicer-range" aria-label={label}>
        {input(variable, "Min", range?.min)}
        {end ? (
          input(end, "Max", range?.max)
        ) : (
          <span className="tauler-empty tauler-incomplete">Choose an end variable</span>
        )}
      </fieldset>
    );
  }

  if (!field) {
    // No field: free input, applied on Enter or blur.
    return (
      <input
        className="tauler-slicer-input"
        aria-label={label}
        disabled={disabled}
        defaultValue={isUnset(current) ? "" : String(current)}
        key={String(current)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={(e) => {
          const text = e.currentTarget.value.trim();
          set(text === "" ? (multiple ? [] : null) : text);
        }}
      />
    );
  }

  if (o.style === "dropdown") {
    const index = (v: JsonValue) => values.indexOf(v);
    return (
      <select
        className="tauler-slicer-select"
        aria-label={label}
        disabled={disabled}
        multiple={multiple}
        value={
          multiple
            ? (current as JsonValue[]).map((v) => String(index(v)))
            : isUnset(current)
              ? ""
              : String(index(current ?? null))
        }
        onChange={(e) => {
          const chosen = [...e.currentTarget.selectedOptions]
            .filter((opt) => opt.value !== "")
            .map((opt) => values[Number(opt.value)] ?? null);
          set(multiple ? chosen : (chosen[0] ?? null));
        }}
      >
        {showAll && !multiple && <option value="">All</option>}
        {values.map((v, i) => (
          <option key={String(v)} value={String(i)}>
            {text(v)}
          </option>
        ))}
      </select>
    );
  }

  const className = o.style === "buttons" ? "tauler-slicer tauler-slicer-buttons" : "tauler-slicer";
  return (
    <fieldset className={className} aria-label={label}>
      {showAll && (
        <button
          type="button"
          aria-pressed={isUnset(current)}
          disabled={disabled}
          onClick={() => set(multiple ? [] : null)}
        >
          All
        </button>
      )}
      {values.map((v) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={isSelected(current, v)}
          disabled={disabled}
          onClick={() => pick(v)}
        >
          {text(v)}
        </button>
      ))}
    </fieldset>
  );
};

export const builtinRenderers: WidgetRenderers = {
  "line-chart": LineChartRenderer,
  "area-chart": AreaChartRenderer,
  "bar-chart": BarChartRenderer,
  histogram: HistogramRenderer,
  "box-plot": BoxPlotRenderer,
  "combo-chart": ComboChartRenderer,
  "scatter-chart": ScatterChartRenderer,
  "pie-chart": PieChartRenderer,
  "funnel-chart": FunnelChartRenderer,
  "waterfall-chart": WaterfallChartRenderer,
  treemap: TreemapRenderer,
  sunburst: SunburstRenderer,
  sankey: SankeyRenderer,
  heatmap: HeatmapRenderer,
  "radar-chart": RadarChartRenderer,
  ...mapRenderers(),
  "candlestick-chart": CandlestickChartRenderer,
  timeline: TimelineRenderer,
  kpi: KpiRenderer,
  table: TableRenderer,
  matrix: MatrixRenderer,
  text: TextRenderer,
  gauge: GaugeRenderer,
  slicer: SlicerRenderer,
};
