import {
  type ColorRule,
  type ColorScale,
  type EncodingType,
  matchColorRule,
  type NumberFormat,
  radarChartWidget,
  scaleColor,
  type Widget,
} from "@tauler/core";
import { aggregateValues, applyTransforms, type DataFrame, type LogicalType } from "@tauler/data";
import { dateFormatter, readDate } from "./dates.js";
import {
  formatNumber,
  type ResolvedTheme,
  rgbHex,
  textOn,
  type ValueLabels,
  valueText,
} from "./format.js";
import type { LoadedMap } from "./maps.js";

/**
 * Translation from Tauler's portable widget description to ECharts options. Pure (no DOM), so it
 * is unit-tested and replaceable: documents never contain ECharts configuration (ADR-0005).
 */

/** Encoding type from the channel, else from the field's logical type. */
export function encodingType(widget: Widget, channel: string, frame: DataFrame): EncodingType {
  const spec = widget.encoding?.[channel];
  if (spec?.type) return spec.type;
  const logical: LogicalType | undefined = frame.fields.find((f) => f.name === spec?.field)?.type;
  if (logical === "date" || logical === "timestamp") return "temporal";
  if (logical === "integer" || logical === "number") return "quantitative";
  return "nominal";
}

/**
 * The current click selection of a chart: which channel the click sets, and whether a value (as
 * the chart shows it, a string) is selected. Charts dim what is not selected.
 */
export interface ChartSelection {
  channel: string;
  isSelected: (text: string) => boolean;
}

/** Width and height of the room for a chart, in pixels. */
export interface ChartSize {
  width: number;
  height: number;
}

/**
 * Most categories, series or parts a chart draws, and the widget says when there are more. Each is
 * an element of its own or several: tens of thousands take seconds to draw and cannot be told apart.
 */
export const MAX_DRAWN = 1000;

/** Opacity of unselected points while something is selected. */
export const DIMMED = 0.3;

/** Item opacity for one category under the selection, or undefined when nothing is dimmed. */
function dimmed(selection: ChartSelection | undefined, channel: string, text: string) {
  return selection?.channel === channel && !selection.isSelected(text) ? DIMMED : undefined;
}

interface Axis {
  show?: boolean;
  title?: string;
  labelRotate?: number;
  gridlines?: boolean;
  min?: number;
  max?: number;
  format?: NumberFormat;
}

interface CartesianOptions {
  line?: {
    smooth?: boolean;
    width?: number;
    area?: boolean;
    opacity?: number;
    markers?: "auto" | "always" | "never";
    stacked?: boolean;
  };
  bars?: { horizontal?: boolean; stacked?: boolean; radius?: number; maxWidth?: number };
  points?: { size?: number; opacity?: number };
  legend?: { show?: boolean; position?: "top" | "bottom" | "left" | "right" };
  xAxis?: Axis;
  yAxis?: Axis;
  dataLabels?: { show?: boolean; format?: NumberFormat };
  seriesColors?: Record<string, string>;
  tooltip?: boolean;
  combo?: { secondaryAxis?: boolean; smooth?: boolean; radius?: number };
  y2Axis?: Axis;
}

function legendOption(
  legend: CartesianOptions["legend"],
  seriesCount: number,
  theme: ResolvedTheme,
) {
  const show = legend?.show ?? seriesCount > 1;
  const position = legend?.position ?? "top";
  const vertical = position === "left" || position === "right";
  return {
    show,
    type: "scroll",
    icon: "circle",
    itemWidth: 9,
    itemHeight: 9,
    itemGap: 18,
    padding: [4, 6],
    pageIconSize: 10,
    pageIconColor: theme.text,
    pageTextStyle: { color: theme.mutedText },
    inactiveColor: theme.dark ? "#76857e" : "#949c97",
    orient: vertical ? "vertical" : "horizontal",
    [position]: 0,
    ...(vertical ? { top: "middle" } : {}),
    textStyle: {
      color: theme.text,
      fontSize: 12,
      fontWeight: 500,
      width: vertical ? 76 : 130,
      overflow: "truncate",
    },
  };
}

/** Room for the legend so it never overlaps the plot. */
function gridOption(legendShown: boolean, position: string) {
  const pad: Record<string, number> = { left: 6, right: 16, top: 18, bottom: 8 };
  if (legendShown)
    pad[position] =
      (pad[position] ?? 0) +
      (position === "left" || position === "right" ? 104 : position === "bottom" ? 36 : 28);
  // Labels may go up to these bounds: at the very edge the tails of letters are cut off.
  return { ...pad, outerBounds: { left: 0, right: 0, top: 0, bottom: 3 } };
}

function axisOption(
  base: Record<string, unknown>,
  axis: Axis | undefined,
  isValue: boolean,
  theme: ResolvedTheme,
) {
  return {
    ...base,
    show: axis?.show ?? true,
    axisLine: { show: false },
    axisTick: { show: false },
    ...(axis?.title
      ? {
          name: axis.title,
          nameLocation: "middle",
          nameGap: isValue ? 48 : 28,
          nameTextStyle: { color: theme.mutedText },
        }
      : {}),
    axisLabel: {
      color: theme.mutedText,
      fontSize: 11,
      margin: 11,
      hideOverlap: true,
      ...(axis?.labelRotate ? { rotate: axis.labelRotate } : {}),
      ...(isValue
        ? { formatter: (v: number) => formatNumber(v, axis?.format ?? { style: "compact" }) }
        : {}),
    },
    splitLine: {
      show: axis?.gridlines ?? isValue,
      lineStyle: { color: theme.gridline, type: [3, 4] },
    },
    ...(isValue && axis?.min !== undefined ? { min: axis.min } : {}),
    ...(isValue && axis?.max !== undefined ? { max: axis.max } : {}),
  };
}

export function seriesColor(
  name: string,
  index: number,
  options: Pick<CartesianOptions, "seriesColors">,
  theme: ResolvedTheme,
): string {
  const own = options.seriesColors;
  return (
    // hasOwn: a category may be called "constructor".
    (own && Object.hasOwn(own, name) ? own[name] : undefined) ??
    theme.palette[index % theme.palette.length] ??
    "#bf452a"
  );
}

/** Group rows into series by the `series` channel (or one series named after y). */
function splitSeries(
  widget: Widget,
  frame: DataFrame,
  rowValue: (i: number) => unknown[],
  labels: ValueLabels,
) {
  const seriesField = widget.encoding?.series?.field;
  const groups = seriesField ? (frame.columns[seriesField] ?? []) : [];
  const fallback = widget.encoding?.y?.title ?? widget.encoding?.y?.field ?? "value";
  const order: string[] = [];
  const points = new Map<string, unknown[][]>();
  for (let i = 0; i < frame.rowCount; i++) {
    const name = seriesField ? valueText(groups[i], labels) : fallback;
    let list = points.get(name);
    if (!list) {
      list = [];
      points.set(name, list);
      order.push(name);
    }
    list.push(rowValue(i));
  }
  return order.slice(0, MAX_DRAWN).map((name) => ({ name, points: points.get(name) ?? [] }));
}

function base(theme: ResolvedTheme) {
  return {
    backgroundColor: "transparent",
    animation: true,
    animationThreshold: 1200,
    animationDuration: 680,
    animationDurationUpdate: 340,
    animationEasing: "cubicOut",
    animationEasingUpdate: "cubicOut",
    stateAnimation: { duration: 180, easing: "cubicOut" },
    textStyle: {
      fontFamily: theme.fontFamily ?? "Inter, system-ui, sans-serif",
      color: theme.text,
    },
  };
}

function tooltip(theme: ResolvedTheme, show = true, trigger = "item", bars = false) {
  const ink = theme.dark ? "#17211f" : "#fffefa";
  return {
    show,
    trigger,
    confine: true,
    padding: [10, 13],
    backgroundColor: theme.dark ? "#f5f2ec" : "#1c2a26",
    borderWidth: 0,
    textStyle: { color: ink, fontSize: 12 },
    extraCssText: "border-radius:8px;box-shadow:0 6px 24px rgba(13,25,20,.14);",
    transitionDuration: 0.14,
    axisPointer: {
      type: bars ? "shadow" : "line",
      lineStyle: { type: "dashed", color: theme.mutedText, opacity: 0.65 },
      shadowStyle: { color: theme.dark ? "rgba(255,255,255,.06)" : "rgba(32,55,48,.045)" },
    },
  };
}

function lineSymbols(color: string, theme: ResolvedTheme) {
  return {
    symbol: "circle",
    symbolSize: 7,
    itemStyle: { color, borderColor: theme.surface, borderWidth: 1.75 },
    emphasis: { focus: "series", scale: 1.6, lineStyle: { width: "bolder" } },
    blur: { lineStyle: { opacity: 0.45 }, itemStyle: { opacity: 0.45 } },
  };
}

// Keep the first and last columns close in time, even on dense charts.
function barMotion(index: number) {
  return Math.min(index * 28, 180);
}

function areaFill(color: string) {
  return {
    type: "linear",
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color },
      { offset: 1, color: color.startsWith("#") ? `${rgbHex(color)}00` : "transparent" },
    ],
  };
}

export function cartesianOption(
  kind: "line" | "bar" | "area",
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as CartesianOptions;
  const area = kind === "area";
  if (area) kind = "line";
  const xs = frame.columns[widget.encoding?.x?.field ?? ""] ?? [];
  const ys = frame.columns[widget.encoding?.y?.field ?? ""] ?? [];
  // Bars read better as categories, even for dates, unless the document asks for a time axis.
  const temporal =
    kind === "line"
      ? encodingType(widget, "x", frame) === "temporal"
      : widget.encoding?.x?.type === "temporal";
  const groups = splitSeries(widget, frame, (i) => [xs[i], ys[i]], theme.labels);
  const categories = temporal ? undefined : [...new Set(xs.map((x) => valueText(x, theme.labels)))];
  const stacked = kind === "line" ? options.line?.stacked : options.bars?.stacked;
  const horizontal = kind === "bar" && options.bars?.horizontal === true;
  const labels = options.dataLabels;

  const series = groups.map(({ name, points }, index) => {
    let data: unknown[];
    if (temporal) data = [...points].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    else {
      // Several rows for one category sum, like a pivot would.
      const sums = new Map<string, number>();
      for (const [x, y] of points)
        if (typeof y === "number") {
          const key = valueText(x, theme.labels);
          sums.set(key, (sums.get(key) ?? 0) + y);
        }
      data = (categories ?? []).map((c) => {
        const value = sums.get(c) ?? null;
        const opacity = dimmed(selection, "x", c);
        return opacity === undefined ? value : { value, itemStyle: { opacity } };
      });
    }
    const colour = seriesColor(name, index, options, theme);
    const seriesOpacity = dimmed(selection, "series", name);
    const typeSpecific =
      kind === "line"
        ? {
            ...lineSymbols(colour, theme),
            smooth: options.line?.smooth ?? 0.22,
            smoothMonotone: "x",
            lineStyle: {
              width: options.line?.width ?? 2.6,
              cap: "round",
              join: "round",
              color: colour,
              opacity: seriesOpacity,
            },
            showSymbol:
              options.line?.markers === "always" ||
              (options.line?.markers !== "never" && points.length <= 18),
            ...(area || options.line?.area
              ? {
                  areaStyle: {
                    ...(!stacked ? { color: areaFill(colour) } : {}),
                    opacity: (options.line?.opacity ?? (area ? 0.35 : 0.15)) * (seriesOpacity ?? 1),
                  },
                }
              : {}),
          }
        : {
            barMaxWidth: options.bars?.maxWidth ?? 64,
            barCategoryGap: "34%",
            animationDelay: barMotion,
            emphasis: { focus: "self" },
            blur: { itemStyle: { opacity: selection ? DIMMED : 0.56 }, label: { opacity: 0.76 } },
            itemStyle: {
              color: colour,
              borderRadius:
                options.bars?.radius ?? (stacked ? 0 : horizontal ? [0, 5, 5, 0] : [5, 5, 0, 0]),
            },
          };
    return {
      id: `${kind}:${name}`,
      name,
      type: kind,
      data,
      ...typeSpecific,
      itemStyle: {
        ...typeSpecific.itemStyle,
        opacity: seriesOpacity,
      },
      ...(stacked ? { stack: "total" } : {}),
      label: {
        show: labels?.show ?? false,
        position: kind === "bar" && stacked ? "inside" : horizontal ? "right" : "top",
        color: kind === "bar" && stacked ? textOn(colour) : theme.text,
        formatter: (p: { value: unknown }) =>
          formatNumber(
            Array.isArray(p.value) ? p.value[1] : p.value,
            labels?.format ?? { style: "compact" },
          ),
      },
    };
  });

  const legend = legendOption(options.legend, series.length, theme);
  const categoryAxis = axisOption(
    temporal
      ? { type: "time" }
      : { type: "category", data: categories ?? [], boundaryGap: kind === "bar" },
    options.xAxis,
    false,
    theme,
  );
  const valueAxis = axisOption({ type: "value" }, options.yAxis, true, theme);
  return {
    ...base(theme),
    grid: gridOption(legend.show, options.legend?.position ?? "top"),
    tooltip: {
      ...tooltip(theme, options.tooltip, "axis", kind === "bar"),
      valueFormatter: (v: unknown) =>
        formatNumber(Array.isArray(v) ? v[1] : v, options.yAxis?.format),
    },
    legend,
    xAxis: horizontal ? valueAxis : categoryAxis,
    yAxis: horizontal ? categoryAxis : valueAxis,
    series,
  };
}

interface HistogramOptions {
  bins?: number;
  width?: number;
  aggregate?: Parameters<typeof aggregateValues>[1];
  color?: string;
  xAxis?: Axis;
  yAxis?: Axis;
  dataLabels?: CartesianOptions["dataLabels"];
  tooltip?: boolean;
}

/**
 * Ranges of a histogram from the `bin` transform, and the number of rows that are in none.
 * Throws a BinWidthError when the width of the ranges is too small for the values.
 */
export function histogramRanges(widget: Widget, frame: DataFrame) {
  const { bins, width, aggregate } = (widget.options ?? {}) as HistogramOptions;
  const field = widget.encoding?.value?.field ?? "";
  const measure = widget.encoding?.measure?.field;
  const { columns, rowCount } = applyTransforms(frame, [
    {
      type: "bin",
      field,
      ...(bins ? { bins } : {}),
      ...(width ? { width } : {}),
      measures: [
        { operation: "count", as: "rows" },
        measure
          ? { field: measure, operation: aggregate ?? "sum", as: "value" }
          : { operation: "count", as: "value" },
      ],
    },
  ]);
  const ranges: { from: number; to: number; value: unknown }[] = [];
  let outside = 0;
  for (let i = 0; i < rowCount; i++) {
    const from = columns[`${field}_from`]?.[i];
    const to = columns[`${field}_to`]?.[i];
    if (typeof from === "number" && typeof to === "number")
      ranges.push({ from, to, value: columns.value?.[i] });
    else outside = columns.rows?.[i] as number;
  }
  return { ranges, outside };
}

/** Decimals it takes to write a number in full, up to the 20 that every browser can show. */
function decimalsOf(value: number): number {
  const [mantissa = "", exponent] = value.toExponential().split("e");
  const digits = mantissa.replace(/^-?\d\.?/, "").length;
  return Math.min(20, Math.max(0, digits - Number(exponent)));
}

/** Histogram: one bar per range, touching, because the ranges follow each other without a gap. */
export function histogramOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  { ranges } = histogramRanges(widget, frame),
): Record<string, unknown> {
  const options = (widget.options ?? {}) as HistogramOptions;
  const { measure } = widget.encoding ?? {};
  // Enough decimals to tell one limit from the next, unless the document chooses.
  const decimals = ranges.reduce(
    (most, r) => Math.max(most, decimalsOf(r.from), decimalsOf(r.to)),
    0,
  );
  const chosen = options.xAxis?.format;
  const format: NumberFormat =
    chosen?.style === "compact" || chosen?.compact
      ? chosen
      : { decimals: chosen?.style === "percent" ? Math.max(0, decimals - 2) : decimals, ...chosen };
  const names = ranges.map((r) => [r.from, r.to].map((v) => formatNumber(v, format)).join(" – "));
  // ECharts cuts off a label wider than its bar at the edge: leave room for half of it.
  const half = names.reduce((most, name) => Math.max(most, name.length * 3.5), 16);
  const counts = !measure || /^count/.test(options.aggregate ?? "");
  return {
    ...base(theme),
    grid: { ...gridOption(false, "top"), right: Math.min(half, 60) },
    tooltip: {
      ...tooltip(theme, options.tooltip, "axis", true),
      valueFormatter: (v: unknown) => formatNumber(v, options.yAxis?.format),
    },
    xAxis: axisOption({ type: "category", data: names }, options.xAxis, false, theme),
    yAxis: axisOption(
      { type: "value", ...(counts ? { minInterval: 1 } : {}) },
      options.yAxis,
      true,
      theme,
    ),
    series: [
      {
        id: "ranges",
        name: measure ? (measure.title ?? measure.field) : "Count",
        type: "bar",
        barCategoryGap: 0,
        animationDelay: barMotion,
        data: ranges.map((r) => r.value),
        itemStyle: {
          color: options.color ?? theme.palette[0] ?? "#bf452a",
          // A hairline keeps neighbours of the same height apart; on very thin bars it would hide them.
          borderColor: theme.surface,
          borderWidth: ranges.length > 100 ? 0 : 0.5,
        },
        label: {
          show: options.dataLabels?.show ?? false,
          position: "top",
          color: theme.text,
          formatter: (p: { value: unknown }) =>
            formatNumber(p.value, options.dataLabels?.format ?? { style: "compact" }),
        },
      },
    ],
  };
}

/** Columns for `y` and a line for `y2` over the categories of `x`, summed per category. */
export function comboOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as CartesianOptions;
  const enc = widget.encoding ?? {};
  const xs = frame.columns[enc.x?.field ?? ""] ?? [];
  const categories = [...new Set(xs.map((x) => valueText(x, theme.labels)))];
  const sums = (field: string | undefined) => {
    const ys = frame.columns[field ?? ""] ?? [];
    const totals = new Map<string, number>();
    xs.forEach((x, i) => {
      const y = ys[i];
      if (typeof y === "number") {
        const key = valueText(x, theme.labels);
        totals.set(key, (totals.get(key) ?? 0) + y);
      }
    });
    return categories.map((c) => totals.get(c) ?? null);
  };
  const secondary = options.combo?.secondaryAxis ?? true;
  const labels = options.dataLabels;
  const label = {
    show: labels?.show ?? false,
    position: "top",
    color: theme.text,
    formatter: (p: { value: unknown }) =>
      formatNumber(p.value, labels?.format ?? { style: "compact" }),
  };
  const columnName = enc.y?.title ?? enc.y?.field ?? "columns";
  const lineName = enc.y2?.title ?? enc.y2?.field ?? "line";
  const series = [
    {
      id: "columns",
      name: columnName,
      type: "bar",
      barMaxWidth: 56,
      barCategoryGap: "36%",
      animationDelay: barMotion,
      emphasis: { focus: "series" },
      data: sums(enc.y?.field).map((value, i) => {
        const opacity = dimmed(selection, "x", categories[i] ?? "");
        return opacity === undefined ? value : { value, itemStyle: { opacity } };
      }),
      itemStyle: {
        color: seriesColor(columnName, 0, options, theme),
        borderRadius: options.combo?.radius ?? [5, 5, 0, 0],
      },
      label,
    },
    {
      id: "trend",
      name: lineName,
      type: "line",
      yAxisIndex: secondary ? 1 : 0,
      data: sums(enc.y2?.field),
      smooth: options.combo?.smooth ?? 0.22,
      smoothMonotone: "x",
      lineStyle: { width: 2.6, color: seriesColor(lineName, 1, options, theme) },
      ...lineSymbols(seriesColor(lineName, 1, options, theme), theme),
      showSymbol: categories.length <= 18,
      tooltip: {
        valueFormatter: (v: unknown) =>
          formatNumber(v, secondary ? options.y2Axis?.format : options.yAxis?.format),
      },
      label,
    },
  ];
  const legend = legendOption(options.legend, 2, theme);
  const valueAxes = [axisOption({ type: "value" }, options.yAxis, true, theme)];
  // The line's axis draws no gridlines by default: two sets of lines would not align.
  if (secondary)
    valueAxes.push(
      axisOption({ type: "value" }, { gridlines: false, ...options.y2Axis }, true, theme),
    );
  return {
    ...base(theme),
    grid: gridOption(legend.show, options.legend?.position ?? "top"),
    tooltip: {
      ...tooltip(theme, options.tooltip, "axis", true),
      valueFormatter: (v: unknown) => formatNumber(v, options.yAxis?.format),
    },
    legend,
    xAxis: axisOption({ type: "category", data: categories }, options.xAxis, false, theme),
    yAxis: valueAxes,
    series,
  };
}

export function scatterOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as CartesianOptions;
  const xs = frame.columns[widget.encoding?.x?.field ?? ""] ?? [];
  const ys = frame.columns[widget.encoding?.y?.field ?? ""] ?? [];
  const sizes = frame.columns[widget.encoding?.size?.field ?? ""];
  const maxSize = sizes
    ? Math.max(1, ...sizes.filter((v): v is number => typeof v === "number"))
    : 1;
  const baseSize = options.points?.size ?? 10;
  const temporal = encodingType(widget, "x", frame) === "temporal";
  const groups = splitSeries(widget, frame, (i) => [xs[i], ys[i], sizes?.[i]], theme.labels);
  const series = groups.map(({ name, points }, index) => ({
    id: `scatter:${name}`,
    name,
    type: "scatter",
    emphasis: { focus: "series", scale: 1.35 },
    data: points,
    symbolSize: sizes
      ? (v: unknown[]) => Math.max(3, (Number(v[2]) / maxSize) * baseSize * 2.5)
      : baseSize,
    itemStyle: {
      color: seriesColor(name, index, options, theme),
      borderColor: theme.surface,
      borderWidth: 1,
      opacity: (options.points?.opacity ?? 0.8) * (dimmed(selection, "series", name) ?? 1),
    },
    label: {
      show: options.dataLabels?.show ?? false,
      position: "top",
      color: theme.text,
      formatter: (p: { value: unknown[] }) => formatNumber(p.value[1], options.dataLabels?.format),
    },
  }));
  const legend = legendOption(options.legend, series.length, theme);
  return {
    ...base(theme),
    grid: gridOption(legend.show, options.legend?.position ?? "top"),
    tooltip: tooltip(theme, options.tooltip),
    legend,
    xAxis: axisOption(
      { type: temporal ? "time" : "value", scale: true },
      options.xAxis,
      !temporal,
      theme,
    ),
    yAxis: axisOption({ type: "value", scale: true }, options.yAxis, true, theme),
    series,
  };
}

interface PieOptions {
  slices?: { donut?: boolean; innerRadius?: number; sort?: "none" | "asc" | "desc" };
  labels?: {
    show?: boolean;
    content?: "category" | "value" | "percent" | "category-percent";
    position?: "outside" | "inside";
  };
  legend?: CartesianOptions["legend"];
  seriesColors?: Record<string, string>;
  tooltip?: boolean;
}

const PIE_LABELS = {
  category: "{b}",
  value: "{c}",
  percent: "{d}%",
  "category-percent": "{b}\n{d}%",
};

/** The items with the largest values, as many as a chart draws. */
function largestOf<T>(items: T[], value: (item: T) => number): Set<T> {
  if (items.length <= MAX_DRAWN) return new Set(items);
  return new Set([...items].sort((a, b) => value(b) - value(a)).slice(0, MAX_DRAWN));
}

/** Sum of `value` per `category` label, in order of appearance; null when none of its values is a number. */
function categorySums(widget: Widget, frame: DataFrame, labels: ValueLabels) {
  const categories = frame.columns[widget.encoding?.category?.field ?? ""] ?? [];
  const values = frame.columns[widget.encoding?.value?.field ?? ""] ?? [];
  const sums = new Map<string, number | null>();
  categories.forEach((category, i) => {
    const key = valueText(category, labels);
    const sum = sums.get(key) ?? null;
    const v = values[i];
    sums.set(key, isNumber(v) ? (sum ?? 0) + v : sum);
  });
  return sums;
}

/** Sums of the categories that have one: the slices of a pie. */
export function slices(widget: Widget, frame: DataFrame, labels: ValueLabels) {
  return [...categorySums(widget, frame, labels)].filter(
    (entry): entry is [string, number] => entry[1] !== null,
  );
}

export function pieOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as PieOptions;
  const all = slices(widget, frame, theme.labels);
  const largest = largestOf(all, ([, value]) => value);
  const data = all.flatMap((slice, index) => {
    const [name, value] = slice;
    if (!largest.has(slice)) return [];
    const color = seriesColor(name, index, options, theme);
    return {
      name,
      value,
      ...(options.labels?.position === "inside"
        ? { label: { color: textOver(color, theme) } }
        : {}),
      itemStyle: {
        color,
        ...(dimmed(selection, "category", name) ? { opacity: DIMMED } : {}),
      },
    } as { name: string; value: number; itemStyle: object; channels?: object };
  });
  // The small slices as one, so that the shares of the others are still of the total.
  if (largest.size < all.length)
    data.push({
      name: `${all.length - largest.size} more`,
      value: all.reduce((sum, slice) => sum + (largest.has(slice) ? 0 : slice[1]), 0),
      // Not a value of the data: a click on it sets nothing.
      channels: {},
      itemStyle: {
        color: theme.mutedText,
        ...(selection?.channel === "category" ? { opacity: DIMMED } : {}),
      },
    });
  if (options.slices?.sort === "asc") data.sort((a, b) => a.value - b.value);
  if (options.slices?.sort === "desc") data.sort((a, b) => b.value - a.value);
  const donut = options.slices?.donut ?? false;
  const legend = options.legend?.show;
  const position = options.legend?.position ?? "top";
  return {
    ...base(theme),
    tooltip: tooltip(theme, options.tooltip),
    legend: {
      ...legendOption(options.legend, data.length, theme),
      show: options.legend?.show ?? false,
    },
    series: [
      {
        id: "slices",
        type: "pie",
        ...(legend ? { [position]: position === "top" || position === "bottom" ? 30 : 100 } : {}),
        // ECharts would hide the labels of small slices that get in each other's way.
        labelLayout: { hideOverlap: false },
        radius: donut ? [`${options.slices?.innerRadius ?? 50}%`, "72%"] : [0, "72%"],
        center: ["50%", "50%"],
        data,
        animationType: "expansion",
        percentPrecision: 1,
        emphasis: { scale: true, scaleSize: 6, focus: "self" },
        labelLine: {
          length: 10,
          length2: 8,
          smooth: 0.22,
          lineStyle: { color: theme.mutedText, opacity: 0.65 },
        },
        label: {
          show: options.labels?.show ?? true,
          position: options.labels?.position ?? "outside",
          formatter: PIE_LABELS[options.labels?.content ?? "category-percent"],
          fontSize: 12,
          lineHeight: 16,
          color: theme.text,
          overflow: "truncate",
          bleedMargin: 4,
        },
        itemStyle: { borderColor: theme.surface, borderWidth: 2, borderRadius: donut ? 5 : 2 },
      },
    ],
  };
}

interface FunnelOptions {
  labels?: { show?: boolean; content?: "category" | "value" | "percent" | "all" };
  format?: NumberFormat;
  seriesColors?: Record<string, string>;
  tooltip?: boolean;
}

/** Funnel: stages in data order, each labelled with the share it keeps of the previous one. */
export function funnelOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as FunnelOptions;
  const stages = [...categorySums(widget, frame, theme.labels)].slice(0, MAX_DRAWN);
  const content = options.labels?.content ?? "all";
  /** "60.0%" of the stage at `base`, or undefined when there is nothing to compare with. */
  const share = (index: number, base: number) => {
    const value = stages[index]?.[1];
    const from = stages[base]?.[1];
    return index > 0 && typeof value === "number" && typeof from === "number" && from > 0
      ? formatNumber(value / from, { style: "percent", decimals: 1 })
      : undefined;
  };
  return {
    ...base(theme),
    tooltip: {
      ...tooltip(theme, options.tooltip),
      valueFormatter: (value: unknown, index: number) => {
        const previous = share(index, index - 1);
        const first = share(index, 0);
        return [
          formatNumber(value, options.format),
          ...(previous ? [`${previous} of previous`] : []),
          ...(first && index > 1 ? [`${first} of first`] : []),
        ].join(" · ");
      },
    },
    series: [
      {
        id: "stages",
        type: "funnel",
        sort: "none",
        left: 8,
        right: 8,
        top: 8,
        bottom: 8,
        gap: 3,
        emphasis: { focus: "self" },
        data: stages.map(([name, value], index) => ({
          name,
          value,
          itemStyle: {
            color: seriesColor(name, index, options, theme),
            ...(dimmed(selection, "category", name) ? { opacity: DIMMED } : {}),
          },
        })),
        label: {
          show: options.labels?.show ?? true,
          position: "inside",
          // Narrow stages leave part of the text on the widget's background: outline it.
          color: theme.text,
          textBorderColor: theme.surface,
          textBorderWidth: 3,
          formatter: ({ dataIndex }: { dataIndex: number }) => {
            const [name = "", value] = stages[dataIndex] ?? [];
            const percent = share(dataIndex, dataIndex - 1);
            if (content === "category") return name;
            if (content === "percent") return percent ?? "";
            const text = formatNumber(value, options.format);
            if (content === "value") return text;
            return `${name}: ${text}${percent ? ` (${percent})` : ""}`;
          },
        },
        itemStyle: { borderWidth: 0 },
      },
    ],
  };
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** How many rows have no finite number in the `value` channel. */
export function rowsWithoutNumber(widget: Widget, frame: DataFrame): number {
  const values = frame.columns[widget.encoding?.value?.field ?? ""] ?? [];
  return values.reduce<number>((n, v) => n + (isNumber(v) ? 0 : 1), 0);
}

interface WaterfallOptions {
  total?: { show?: boolean; label?: string };
  bars?: { riseColor?: string; fallColor?: string; totalColor?: string };
  xAxis?: Axis;
  yAxis?: Axis;
  dataLabels?: CartesianOptions["dataLabels"];
  tooltip?: boolean;
}

/** Fixed colours: a palette need not have one that reads as a rise and another that reads as a fall. */
const riseAndFall = ({ dark }: ResolvedTheme) =>
  dark ? { rise: "#69cbba", fall: "#ff976f" } : { rise: "#28675e", fall: "#bf452a" };

export function waterfallColors(widget: Widget, theme: ResolvedTheme) {
  const { bars } = (widget.options ?? {}) as WaterfallOptions;
  const { rise, fall } = riseAndFall(theme);
  return {
    rise: bars?.riseColor ?? rise,
    fall: bars?.fallColor ?? fall,
    // Neutral: the first colour of the default palette is the one of a fall.
    total: bars?.totalColor ?? theme.mutedText,
  };
}

interface WaterfallStep {
  name: string;
  /** Undefined when no row of the step has a number: the total stays as it was. */
  change: number | undefined;
  from: number;
  to: number;
}

/** 0.1 + 0.2 - 0.3 is not quite zero: without this it is drawn as a change and reads "-0". */
const settle = (sum: number, largest: number) => (Math.abs(sum) < largest * 1e-12 ? 0 : sum);

/** Steps in data order, each from where the last one ended. Those beyond the limit become one. */
function waterfallSteps(widget: Widget, frame: DataFrame, labels: ValueLabels) {
  const values = frame.columns[widget.encoding?.value?.field ?? ""] ?? [];
  // The sum of each step, undefined without a number, and the largest size it went through.
  const sums = new Map<string, { sum: number | undefined; largest: number }>();
  (frame.columns[widget.encoding?.category?.field ?? ""] ?? []).forEach((category, i) => {
    const name = valueText(category, labels);
    const v = values[i];
    const { sum, largest } = sums.get(name) ?? { sum: undefined, largest: 0 };
    const next = isNumber(v) ? (sum ?? 0) + v : sum;
    sums.set(name, {
      sum: next,
      largest: Math.max(largest, isNumber(v) ? Math.abs(v) : 0, Math.abs(next ?? 0)),
    });
  });
  let total = 0;
  let largest = 0;
  const steps = [...sums].map(([name, step]): WaterfallStep => {
    const from = total;
    const change = step.sum === undefined ? undefined : settle(step.sum, step.largest);
    largest = Math.max(largest, Math.abs(from), step.largest);
    total = settle(total + (change ?? 0), largest);
    return { name, change, from, to: total };
  });
  const rest = steps.splice(MAX_DRAWN);
  if (rest.length > 0) {
    const from = steps.at(-1)?.to ?? 0;
    const change = rest.some((s) => s.change !== undefined)
      ? settle(total - from, largest)
      : undefined;
    steps.push({ name: `${rest.length} more`, change, from, to: total });
  }
  return { steps, total };
}

/**
 * Waterfall: rises are hollow, falls filled and the total striped, so that colour is not all there
 * is. Each bar is a part above zero and a part below it, stacked on an invisible one that holds it
 * up and shows the tooltip.
 */
export function waterfallOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as WaterfallOptions;
  const colors = waterfallColors(widget, theme);
  const { steps, total } = waterfallSteps(widget, frame, theme.labels);
  const labels = options.dataLabels;
  const labelText = (v: number) => formatNumber(v, labels?.format ?? { style: "compact" });
  const bars = steps.map(({ name, change, from, to }, index) => {
    const falls = (change ?? 0) < 0;
    const outline = falls ? colors.fall : change ? colors.rise : theme.mutedText;
    return {
      name,
      change: change ?? null,
      from,
      to,
      empty: change === undefined,
      text: change === undefined ? "" : `${change > 0 ? "+" : ""}${labelText(change)}`,
      // The steps drawn as one are not a value of the data: a click on them sets nothing.
      channels: (index < MAX_DRAWN ? { category: name } : {}) as Record<string, string>,
      itemStyle: {
        color: falls ? colors.fall : theme.surface,
        borderColor: outline,
        borderWidth: 1.5,
        ...(dimmed(selection, "category", name) ? { opacity: DIMMED } : {}),
      } as Record<string, unknown>,
    };
  });
  if (options.total?.show !== false)
    bars.push({
      name: options.total?.label || "Total",
      change: null,
      from: 0,
      to: total,
      empty: false,
      text: labelText(total),
      // Not a value of the data: a click on it sets nothing.
      channels: {},
      itemStyle: {
        color: colors.total,
        decal: {
          color: theme.surface,
          dashArrayX: [1, 0],
          dashArrayY: [2, 5],
          rotation: -Math.PI / 4,
        },
      },
    });
  /** The part of every bar on one side of zero. */
  const part = (below: boolean) => ({
    id: below ? "below" : "above",
    type: "bar",
    stack: "total",
    barMaxWidth: 64,
    animationDelay: barMotion,
    tooltip: { show: false },
    data: bars.map(({ from, to, empty, channels, itemStyle }) => {
      const [low, high] = [Math.min(from, to), Math.max(from, to)];
      const size = below
        ? Math.min(low, 0) - Math.min(high, 0)
        : Math.max(high, 0) - Math.max(low, 0);
      return {
        value: empty ? null : size,
        channels,
        itemStyle,
        // A bar on both sides of zero has its label on top.
        label: { show: (labels?.show ?? false) && below === (high <= 0 && low < 0) },
      };
    }),
    label: {
      position: below ? "bottom" : "top",
      color: theme.text,
      formatter: ({ dataIndex }: { dataIndex: number }) => bars[dataIndex]?.text ?? "",
    },
  });
  const value = widget.encoding?.value;
  return {
    ...base(theme),
    grid: gridOption(false, "top"),
    tooltip: {
      ...tooltip(theme, options.tooltip, "axis", true),
      // ECharts passes a missing value as NaN, and asks for the bar as a whole, as an empty list.
      valueFormatter: (v: unknown) =>
        Array.isArray(v) ? "" : formatNumber(Number.isNaN(v) ? null : v, options.yAxis?.format),
    },
    xAxis: axisOption(
      { type: "category", data: bars.map((b) => b.name) },
      options.xAxis,
      false,
      theme,
    ),
    yAxis: axisOption({ type: "value" }, options.yAxis, true, theme),
    series: [
      {
        id: "base",
        name: value?.title ?? value?.field,
        type: "bar",
        stack: "total",
        barMaxWidth: 64,
        silent: true,
        itemStyle: { color: "transparent" },
        dimensions: ["step", "start", "Change", "Running total"],
        encode: { x: 0, y: 1, tooltip: [2, 3] },
        // Up to the end of the bar nearest to zero.
        data: bars.map(({ change, from, to }, i) => [
          i,
          from * to <= 0 ? 0 : Math.abs(from) < Math.abs(to) ? from : to,
          change,
          to,
        ]),
      },
      part(false),
      part(true),
    ],
  };
}

interface Box {
  name: string;
  /** Undefined when no row of the category has a number. */
  spread?: {
    count: number;
    /** Ends of the whiskers and the quartiles between them: low, Q1, median, Q3, high. */
    ends: [number, number, number, number, number];
    /** Lowest first. */
    outliers: number[];
  };
}

/**
 * Spread of `value` per category. Quartiles interpolate between the two nearest values, as
 * percentile_cont in SQL and QUARTILE.INC in spreadsheets do. Whiskers reach the furthest values
 * within 1.5 times the height of the box from it (Tukey); values beyond them are outliers.
 */
function boxes(widget: Widget, frame: DataFrame, labels: ValueLabels): Box[] {
  const values = frame.columns[widget.encoding?.value?.field ?? ""] ?? [];
  const groups = new Map<string, number[]>();
  (frame.columns[widget.encoding?.category?.field ?? ""] ?? []).forEach((category, i) => {
    const name = valueText(category, labels);
    const group = groups.get(name) ?? [];
    groups.set(name, group);
    const v = values[i];
    if (isNumber(v)) group.push(v);
  });
  return [...groups].slice(0, MAX_DRAWN).map(([name, group]) => {
    if (group.length === 0) return { name };
    const sorted = group.sort((a, b) => a - b);
    const at = (i: number) => sorted[i] as number;
    const quantile = (share: number) => {
      const position = (sorted.length - 1) * share;
      const below = Math.floor(position);
      const low = at(below);
      return low + (at(Math.ceil(position)) - low) * (position - below);
    };
    const [q1, median, q3] = [quantile(0.25), quantile(0.5), quantile(0.75)];
    const reach = 1.5 * (q3 - q1);
    // In decimals, a value exactly at the limit can come out just beyond it.
    const slack = 1e-13 * Math.max(Math.abs(q1), Math.abs(q3));
    const isInside = (v: number) => v >= q1 - reach - slack && v <= q3 + reach + slack;
    const inside = sorted.filter(isInside);
    // With few values the furthest one inside may be within the box: the whisker then has no length.
    const low = Math.min(inside[0] ?? q1, q1);
    const high = Math.max(inside.at(-1) ?? q3, q3);
    return {
      name,
      spread: {
        count: sorted.length,
        ends: [low, q1, median, q3, high],
        outliers: sorted.filter((v) => !isInside(v)),
      },
    };
  });
}

/** Heights at which the dots of one box are told apart: closer ones cover each other anyway. */
const OUTLIER_STEPS = 200;

interface BoxPlotOptions {
  color?: string;
  xAxis?: Axis;
  yAxis?: Axis;
  tooltip?: boolean;
}

/** Box plot: one box per category, and a dot per outlier. */
export function boxPlotOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as BoxPlotOptions;
  const all = boxes(widget, frame, theme.labels);
  const color = options.color ?? theme.palette[0] ?? "#bf452a";
  const fill = scaleColor(0.15, { min: theme.surface, max: color }, { min: 0, max: 1 }) ?? color;
  const format = (v: number) => formatNumber(v, options.yAxis?.format);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const { spread } of all)
    for (const v of spread ? [...spread.ends, spread.outliers[0], spread.outliers.at(-1)] : [])
      if (v !== undefined) {
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
  // Dots are told apart by their height on the axis, which the document can make shorter than the data.
  // Limits the wrong way round turn the axis of every chart upside down.
  const [bottom = min, top = max] = [options.yAxis?.min ?? min, options.yAxis?.max ?? max].sort(
    (a, b) => a - b,
  );
  const items = all.map(({ name, spread }) => ({
    name,
    spread,
    channels: { category: name },
    opacity: dimmed(selection, "category", name) ?? 1,
  }));
  const value = widget.encoding?.value;
  return {
    ...base(theme),
    grid: gridOption(false, "top"),
    tooltip: {
      ...tooltip(theme, options.tooltip, "axis", true),
      // ECharts also asks for the box as a whole, as an empty list. Counts come as text.
      valueFormatter: (v: unknown) =>
        typeof v === "number" && !Number.isNaN(v) ? format(v) : typeof v === "string" ? v : "",
    },
    xAxis: axisOption(
      { type: "category", data: all.map((b) => b.name) },
      options.xAxis,
      false,
      theme,
    ),
    yAxis: axisOption({ type: "value", scale: true }, options.yAxis, true, theme),
    series: [
      {
        id: "boxes",
        name: value?.title ?? value?.field,
        type: "boxplot",
        itemStyle: { color: fill, borderColor: color, borderWidth: 1.5 },
        dimensions: [
          "category",
          "Lower whisker",
          "Lower quartile",
          "Median",
          "Upper quartile",
          "Upper whisker",
          { name: "Outliers", type: "ordinal" },
          { name: "Rows", type: "ordinal" },
        ],
        encode: { x: 0, y: [1, 2, 3, 4, 5], tooltip: [5, 4, 3, 2, 1, 6, 7] },
        data: items.flatMap(({ spread, channels, opacity }, i) => {
          if (!spread) return [];
          const { ends, outliers, count } = spread;
          const [first, last] = [outliers[0], outliers.at(-1)];
          const beyond =
            first === undefined || last === undefined
              ? ""
              : ` (${format(first)}${first === last ? "" : ` – ${format(last)}`})`;
          return {
            value: [i, ...ends, `${formatNumber(outliers.length)}${beyond}`, formatNumber(count)],
            channels,
            itemStyle: { opacity },
          };
        }),
      },
      {
        id: "outliers",
        type: "scatter",
        symbolSize: 5,
        tooltip: { show: false },
        itemStyle: { color: "transparent", borderColor: color, borderWidth: 1 },
        data: items.flatMap(({ spread, channels, opacity }, i) => {
          const drawn = new Map<number, number>();
          for (const v of spread?.outliers ?? []) {
            if (v < bottom || v > top) continue;
            // The ends stay exact: lowest first below the box, highest last above it.
            const step = Math.round(((v - bottom) / (top - bottom)) * OUTLIER_STEPS);
            if (!drawn.has(step) || v > (spread?.ends[4] ?? v)) drawn.set(step, v);
          }
          return [...drawn.values()].map((v) => ({
            value: [i, v],
            channels,
            itemStyle: { opacity },
          }));
        }),
      },
    ],
  };
}

interface TreemapOptions {
  labels?: { show?: boolean; content?: "category" | "value" | "all" };
  format?: NumberFormat;
  seriesColors?: Record<string, string>;
  tooltip?: boolean;
}

/** Channels that split a total into levels, outermost first. */
const LEVELS = ["category", "detail", "detail2", "detail3"] as const;

/** One value of a level, within one value of each level before it. */
export interface Part {
  text: string;
  /** What is drawn of it: its children and `own`. */
  value: number;
  /** Amount of the rows that end here, with every deeper level empty. Zero when nothing is drawn. */
  own: number;
  /** Text of this level and the ones before it. */
  channels: Record<string, string>;
  children: Part[];
  /** Stands for parts too small to draw: not a value of the data. */
  merged?: boolean;
}

interface Group {
  /** Rows that end here and have a number. */
  rows: number;
  sum: number;
  largest: number;
  children: Map<string, Group>;
}

/**
 * Sums `value` per path through the levels. A path ends at its last level that is not empty; empty
 * values before that are a part of their own. Totals of zero or less are left out and counted, and
 * so are rows without a number. First-level parts stay in the list, even with nothing to draw, so
 * that the colours of the others do not depend on it. With `fill`, rows that end one level before the
 * last go into the empty value of the last one. Of too many parts the small ones are merged.
 */
export function readParts(widget: Widget, frame: DataFrame, labels: ValueLabels, fill = false) {
  const enc = widget.encoding ?? {};
  const levels = LEVELS.filter((c) => enc[c]);
  const columns = levels.map((c) => frame.columns[enc[c]?.field ?? ""] ?? []);
  const values = frame.columns[enc.value?.field ?? ""] ?? [];
  const group = (groups: Map<string, Group>, value: unknown) => {
    const text = valueText(value, labels);
    const found = groups.get(text) ?? { rows: 0, sum: 0, largest: 0, children: new Map() };
    groups.set(text, found);
    return found;
  };
  const root = new Map<string, Group>();
  let unnumbered = 0;
  for (let i = 0; i < frame.rowCount; i++) {
    const path = columns.map((column) => column[i] ?? null);
    while (path.length > 1 && path.at(-1) === null) path.pop();
    if (fill && path.length === levels.length - 1) path.push(null);
    const v = values[i];
    let end = group(root, path[0]);
    if (!isNumber(v)) {
      unnumbered++;
      continue;
    }
    for (const value of path.slice(1)) end = group(end.children, value);
    end.rows++;
    end.sum += v;
    end.largest = Math.max(end.largest, Math.abs(v), Math.abs(end.sum));
  }
  let count = 0;
  let without = 0;
  const read = (groups: Map<string, Group>, above: Record<string, string>, depth: number): Part[] =>
    [...groups].map(([text, { rows, sum, largest, children }]) => {
      const channels = { ...above, [levels[depth] ?? ""]: text };
      const parts = read(children, channels, depth + 1).filter((p) => p.value > 0);
      const own = Math.max(0, settle(sum, largest));
      if (own > 0) count++;
      else if (rows > 0) without++;
      return {
        text,
        value: parts.reduce((n, p) => n + p.value, own),
        own,
        channels,
        children: parts,
      };
    });
  const parts = read(root, {}, 0);
  if (count <= MAX_DRAWN) return { parts, levels, count, without, unnumbered };
  const ends = (nodes: Part[]): Part[] =>
    nodes.flatMap((p) => [...(p.own > 0 ? [p] : []), ...ends(p.children)]);
  const largest = largestOf(ends(parts), (p) => p.own);
  /** The small parts next to each other as one, so that the sizes of the others stay right. */
  const merge = (nodes: Part[], channels: Part["channels"], own = 0): Part[] => {
    const trimmed = nodes.map(trim);
    const small = nodes.filter((p, i) => p.value > 0 && trimmed[i]?.value === 0);
    const value = small.reduce((sum, p) => sum + p.value, own);
    if (value === 0) return trimmed;
    const text = `${ends(small).length + (own > 0 ? 1 : 0)} more`;
    return [...trimmed, { text, value, own: value, channels, children: [], merged: true }];
  };
  const trim = (part: Part): Part => {
    if (!ends([part]).some((p) => largest.has(p)))
      return { ...part, value: 0, own: 0, children: [] };
    const own = largest.has(part) ? part.own : 0;
    const children = merge(part.children, part.channels, part.own - own);
    return { ...part, own, children: children.filter((p) => p.value > 0) };
  };
  return { parts: merge(parts, {}), levels, count, without, unnumbered };
}

/** Colour of a first-level part, for everything in it. */
const partColor = (part: Part, index: number, options: TreemapOptions, theme: ResolvedTheme) =>
  part.merged ? theme.mutedText : seriesColor(part.text, index, options, theme);

/** Where a part is, for the tooltip. Merged ones have the channels of what holds them. */
const pathOf = ({ channels, merged, text }: Part) =>
  [...Object.values(channels), ...(merged ? [text] : [])].join(" › ");

/** `color` as far into the widget's background as `share` leaves, as see-through as it was. */
const faded = (color: string, share: number, theme: ResolvedTheme) =>
  color === "transparent"
    ? color
    : `${scaleColor(share, { min: theme.surface, max: color }, { min: 0, max: 1 }) ?? color}${color.slice(7)}`;

/** Whether a part is out of the selection: of another value on its level, or ending before it. */
const isOff = (selection: ChartSelection, channels: Part["channels"]) =>
  !(selection.channel in channels) || !selection.isSelected(channels[selection.channel] ?? "");

/** Readable text on a fill. On a see-through one it sits on the widget's background. */
const textOver = (fill: string, theme: ResolvedTheme) =>
  /^#(.{3}|.{6}(ff)?)$/i.test(fill) ? textOn(fill) : theme.text;

/** Treemap: rectangles per value of the last level, in groups under a header for each level before it. */
export function treemapOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as TreemapOptions;
  const { value: measure } = widget.encoding ?? {};
  const { parts, levels } = readParts(widget, frame, theme.labels, true);
  const content = options.labels?.content ?? "all";
  const picked = levels.some((c) => c === selection?.channel) ? selection : undefined;
  const isLast = (depth: number) => depth === levels.length - 1;
  const leaf = (part: Part, color: string) => {
    const { text, own: value, channels } = part;
    const off = picked !== undefined && isOff(picked, channels);
    // Treemaps apply opacity to labels only, so blend the rectangle into the background.
    const fill = off ? faded(color, DIMMED, theme) : color;
    return {
      name: pathOf(part),
      value,
      channels,
      itemStyle: { color: fill, ...(off ? { opacity: DIMMED } : {}) },
      label: {
        color: textOver(fill, theme),
        // A function: ECharts would read "{c}" in a string as a template.
        formatter: () =>
          [
            ...(content === "value" ? [] : [text]),
            ...(content === "category" ? [] : [formatNumber(value, options.format)]),
          ].join("\n"),
      },
    };
  };
  const none = valueText(null, theme.labels);
  const draw = (part: Part, color: string, depth: number): { off: boolean; item: object } => {
    const { text, own, channels } = part;
    if (part.merged || isLast(depth)) {
      const item = leaf(part, color);
      return { off: item.itemStyle.opacity !== undefined, item };
    }
    const children = part.children.map((p) => draw(p, color, depth + 1));
    // What has no value in the next level is a rectangle there, named as an empty value.
    const rest: Part = {
      text: none,
      value: own,
      own,
      channels: { ...channels, [levels[depth + 1] ?? ""]: none },
      children: [],
    };
    if (own > 0) children.push(draw(rest, color, levels.length - 1));
    const off = children.every((c) => c.off);
    return {
      off,
      item: {
        name: Object.values(channels).join(" › "),
        channels,
        children: children.map((c) => c.item),
        // Seen when the group is too small to show what is in it.
        itemStyle: { color: off ? faded(color, DIMMED, theme) : color },
        ...(depth > 0 ? { upperLabel: { formatter: () => text } } : {}),
      },
    };
  };
  return {
    ...base(theme),
    tooltip: {
      ...tooltip(theme, options.tooltip),
      valueFormatter: (value: unknown) => formatNumber(value, options.format),
    },
    series: [
      {
        id: "parts",
        type: "treemap",
        // Names the root, whose total shows when hovering the gaps between rectangles.
        name: measure?.title ?? measure?.field,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        data: parts.flatMap((part, index) =>
          part.value > 0 ? [draw(part, partColor(part, index, options, theme), 0).item] : [],
        ),
        label: { show: options.labels?.show ?? true },
        upperLabel: { show: levels.length > 1, color: theme.text, height: 22 },
        itemStyle: { borderColor: theme.surface, gapWidth: 3, borderRadius: 3 },
        // The root gets no header.
        levels: [{ upperLabel: { show: false } }],
      },
    ],
  };
}

/**
 * Sunburst: a ring per level, each part in the colour of its category, paler further out. A part
 * whose rows end at its level leaves the rings around it empty. `size` is the room to draw in.
 */
export function sunburstOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
  size?: ChartSize,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as TreemapOptions;
  const { value: measure } = widget.encoding ?? {};
  const { parts, levels } = readParts(widget, frame, theme.labels);
  const content = options.labels?.content ?? "category";
  const picked = levels.some((c) => c === selection?.channel) ? selection : undefined;
  const radius = Math.max(0, Math.min(size?.width || 300, size?.height || 300) / 2 - 4);
  const depthOf = (nodes: Part[]): number =>
    nodes.reduce((most, p) => (p.value > 0 ? Math.max(most, 1 + depthOf(p.children)) : most), 0);
  const rings = depthOf(parts);
  // One click does one thing: where it sets a variable it does not zoom in too.
  const zooms = !widget.interactions?.click && rings > 1;
  // Labels fit the rings as they are after zooming in, when the centre takes the room of one.
  const ring = radius / (rings + (zooms ? 1 : 0));
  const draw = (part: Part, color: string, depth: number): { off: boolean; item: object } => {
    const { text, value, channels } = part;
    const children = part.children.map((p) => draw(p, color, depth + 1));
    // What holds a selected part stays as it is.
    const off = picked !== undefined && isOff(picked, channels) && children.every((c) => c.off);
    const fill =
      depth === 0 && !off ? color : faded(color, 0.8 ** depth * (off ? DIMMED : 1), theme);
    return {
      off,
      item: {
        name: pathOf(part),
        value,
        channels,
        children: children.map((c) => c.item),
        itemStyle: { color: fill },
        label: {
          color: textOver(fill, theme),
          // Room for the lines of text in the middle of the ring.
          minAngle: ((content === "all" ? 28 : 14) / ((depth + 0.5) * ring)) * (180 / Math.PI),
          // A function: ECharts would read "{c}" in a string as a template.
          formatter: () =>
            [
              ...(content === "value" ? [] : [text]),
              ...(content === "category" ? [] : [formatNumber(value, options.format)]),
            ].join("\n"),
        },
      },
    };
  };
  return {
    ...base(theme),
    tooltip: {
      ...tooltip(theme, options.tooltip),
      valueFormatter: (value: unknown) => formatNumber(value, options.format),
    },
    series: [
      {
        id: "parts",
        type: "sunburst",
        // Names the centre, whose total shows when hovering it.
        name: measure?.title ?? measure?.field,
        radius: [0, radius],
        nodeClick: zooms ? "rootToNode" : false,
        data: parts.flatMap((part, index) =>
          part.value > 0 ? [draw(part, partColor(part, index, options, theme), 0).item] : [],
        ),
        label: {
          // In a thinner ring nothing is left of a name but dots.
          show: (options.labels?.show ?? true) && ring >= 24,
          fontSize: 11,
          width: Math.max(0, ring - 4),
          overflow: "truncate",
        },
        itemStyle: { borderColor: theme.surface, borderWidth: 1.5, borderRadius: 3 },
        // The centre, there once a part is zoomed in on: a click on it goes back.
        levels: [
          {
            itemStyle: { color: theme.surface },
            label: {
              show: true,
              color: theme.text,
              fontSize: 18,
              overflow: "none",
              rotate: 0,
              formatter: () => "←",
            },
          },
        ],
      },
    ],
  };
}

interface Flow {
  from: string;
  to: string;
  value: number;
}

/** Above this the drawing is unreadable, and slow to lay out. */
const MAX_PLACES = 100;
const MAX_FLOWS = 500;

/**
 * Flows from `from` to `to` with the amounts of equal pairs summed, grouped by `from`, and what is not
 * drawn: rows without a number, rows that stay where they are and flows without a total above zero.
 * `loop` names the places of a circular flow, if there is one, starting and ending with the same.
 */
export function readFlows(widget: Widget, frame: DataFrame, labels: ValueLabels) {
  const { from, to, value } = widget.encoding ?? {};
  const targets = frame.columns[to?.field ?? ""] ?? [];
  const values = frame.columns[value?.field ?? ""] ?? [];
  const sums = new Map<string, Map<string, { sum: number; largest: number }>>();
  let unnumbered = 0;
  let still = 0;
  (frame.columns[from?.field ?? ""] ?? []).forEach((source, i) => {
    const v = values[i];
    const [a, b] = [valueText(source, labels), valueText(targets[i], labels)];
    if (!isNumber(v)) unnumbered++;
    else if (a === b) still++;
    else {
      const ends = sums.get(a) ?? new Map<string, { sum: number; largest: number }>();
      sums.set(a, ends);
      const { sum, largest } = ends.get(b) ?? { sum: 0, largest: 0 };
      ends.set(b, { sum: sum + v, largest: Math.max(largest, Math.abs(v), Math.abs(sum + v)) });
    }
  });
  const all = [...sums].flatMap(([a, ends]) =>
    [...ends].map(
      ([b, { sum, largest }]): Flow => ({ from: a, to: b, value: settle(sum, largest) }),
    ),
  );
  const flows = all.filter((f) => f.value > 0);
  return { flows, unnumbered, still, without: all.length - flows.length, loop: findLoop(flows) };
}

/** Takes away places that nothing flows into, one after another: what remains has a loop. */
function findLoop(flows: Flow[]): string[] | undefined {
  const sources = new Map<string, Set<string>>();
  const targets = new Map<string, string[]>();
  for (const { from, to } of flows) {
    sources.set(from, sources.get(from) ?? new Set());
    sources.set(to, (sources.get(to) ?? new Set()).add(from));
    const ends = targets.get(from);
    if (ends) ends.push(to);
    else targets.set(from, [to]);
  }
  const free = [...sources].flatMap(([place, into]) => (into.size === 0 ? [place] : []));
  for (let place = free.pop(); place !== undefined; place = free.pop()) {
    sources.delete(place);
    for (const to of targets.get(place) ?? []) {
      const into = sources.get(to);
      into?.delete(place);
      if (into?.size === 0) free.push(to);
    }
  }
  // Every place left has another one before it: going back comes round to one already seen.
  const path: string[] = [];
  const seen = new Map<string, number>();
  let [place] = sources.keys();
  while (place !== undefined && !seen.has(place)) {
    seen.set(place, path.push(place) - 1);
    [place] = sources.get(place) ?? [];
  }
  return place === undefined ? undefined : [...path.slice(seen.get(place)), place].reverse();
}

/** The largest flows, as many as can be told apart, in the order given. */
export function drawnFlows(flows: Flow[]): Flow[] {
  const largest = [...flows].sort((a, b) => b.value - a.value).slice(0, MAX_FLOWS);
  const places = new Set<string>();
  const end = largest.findIndex(({ from, to }) => places.add(from).add(to).size > MAX_PLACES);
  const drawn = new Set(end === -1 ? largest : largest.slice(0, end));
  return flows.filter((f) => drawn.has(f));
}

/** Sankey: a bar per place and a band per flow. The flows must not go in a circle. `size` is the room to draw in. */
export function sankeyOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
  size?: ChartSize,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as TreemapOptions;
  const flows = drawnFlows(readFlows(widget, frame, theme.labels).flows);
  const isOff = ({ from, to }: Flow) =>
    (dimmed(selection, "from", from) ?? dimmed(selection, "to", to)) !== undefined;
  const places = new Map<string, { in: number; out: number; off: boolean }>();
  for (const flow of flows)
    for (const [name, side] of [
      [flow.from, "out"],
      [flow.to, "in"],
    ] as const) {
      const place = places.get(name) ?? { in: 0, out: 0, off: true };
      places.set(name, place);
      place[side] += flow.value;
      place.off &&= isOff(flow);
    }
  const content = options.labels?.content ?? "category";
  const show = options.labels?.show ?? true;
  const height = size?.height || 300;
  const edge = Math.min(8, height / 8);
  return {
    ...base(theme),
    tooltip: {
      ...tooltip(theme, options.tooltip),
      valueFormatter: (value: unknown) => formatNumber(value, options.format),
    },
    series: [
      {
        id: "flows",
        type: "sankey",
        left: 4,
        right: 4,
        top: edge,
        bottom: edge,
        nodeWidth: 12,
        // Gaps as high as the chart would turn the drawing upside down: give them a third at most.
        nodeGap: Math.min(10, (height - 2 * edge) / 3 / places.size),
        draggable: false,
        data: [...places].map(([name, place], index) => ({
          name,
          // A click sets the side it is asked for, if flows leave or reach the place.
          channels: {
            ...(place.out > 0 ? { from: name } : {}),
            ...(place.in > 0 ? { to: name } : {}),
          },
          itemStyle: {
            color: seriesColor(name, index, options, theme),
            ...(place.off ? { opacity: DIMMED } : {}),
          },
          label: {
            // Places in the last column would write beyond the edge.
            position: place.out > 0 ? "right" : "left",
            // A function: ECharts would read "{c}" in a string as a template.
            formatter: () =>
              [
                ...(content === "value" ? [] : [name]),
                ...(content === "category"
                  ? []
                  : [formatNumber(Math.max(place.in, place.out), options.format)]),
              ].join(": "),
          },
        })),
        links: flows.map((flow) => ({
          source: flow.from,
          target: flow.to,
          value: flow.value,
          channels: { from: flow.from, to: flow.to },
          ...(isOff(flow) ? { lineStyle: { opacity: 0.08 } } : {}),
        })),
        label: {
          show,
          color: theme.text,
          textBorderColor: theme.surface,
          textBorderWidth: 2,
        },
        emphasis: { focus: "adjacency", label: { show } },
        labelLayout: { hideOverlap: true },
        lineStyle: { color: "source", opacity: 0.35 },
        itemStyle: { borderWidth: 0, borderRadius: 3 },
      },
    ],
  };
}

interface ColorScaleOptions {
  colorScale?: ColorScale;
  format?: NumberFormat;
  legend?: CartesianOptions["legend"];
}

/** Colour per value, between the two ends of a scale, and the legend that explains it. */
function colorLegend(values: number[], options: ColorScaleOptions, theme: ResolvedTheme) {
  const main = theme.palette[0] ?? "#bf452a";
  const scale = options.colorScale ?? {
    min: scaleColor(0.1, { min: theme.surface, max: main }, { min: 0, max: 1 }) ?? main,
    max: main,
  };
  const range = {
    min: values.reduce((m, v) => Math.min(m, v), Number.POSITIVE_INFINITY),
    max: values.reduce((m, v) => Math.max(m, v), Number.NEGATIVE_INFINITY),
  };
  const stops = (scale.mid ? [0, 0.5, 1] : [0, 1]).map((t) =>
    scaleColor(t, { ...scale, minValue: 0, maxValue: 1 }, { min: 0, max: 1 }),
  );
  let low = scale.minValue ?? range.min;
  let high = scale.maxValue ?? range.max;
  // A scale may run from a high value to a low one; the legend needs its lowest value first.
  if (values.length && low > high) {
    [low, high] = [high, low];
    stops.reverse();
  }
  const ends = values.length ? [high, low].map((v) => formatNumber(v, options.format)) : [];
  // Without a range the legend still needs two different ends.
  if (!values.length) [low, high] = [0, 1];
  else if (low === high) [low, high] = [low - 1, low + 1];

  const position = options.legend?.position ?? "top";
  const vertical = position === "left" || position === "right";
  return {
    colorOf: (value: number) => scaleColor(value, scale, range) ?? main,
    visualMap: {
      type: "continuous",
      show: options.legend?.show ?? true,
      min: low,
      max: high,
      text: ends,
      formatter: (value: unknown) => formatNumber(value, options.format),
      inRange: { color: stops },
      orient: vertical ? "vertical" : "horizontal",
      left: vertical ? undefined : "center",
      ...(vertical ? { top: "middle" } : {}),
      [position]: 0,
      itemWidth: 12,
      itemHeight: 60,
      padding: 0,
      textStyle: { color: theme.mutedText },
    },
  };
}

interface HeatmapOptions extends ColorScaleOptions {
  aggregate?: Parameters<typeof aggregateValues>[1];
  xAxis?: Axis;
  yAxis?: Axis;
  dataLabels?: CartesianOptions["dataLabels"];
  tooltip?: boolean;
}

/** Heatmap: `values` aggregated per `rows` and `columns` value, as colours between two ends. */
export function heatmapOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as HeatmapOptions;
  const enc = widget.encoding ?? {};
  const texts = (channel: string) =>
    (frame.columns[enc[channel]?.field ?? ""] ?? []).map((v) => valueText(v, theme.labels));
  const rowOf = texts("rows");
  const columnOf = texts("columns");
  const rows = [...new Set(rowOf)];
  const columns = [...new Set(columnOf)];
  const values = frame.columns[enc.values?.field ?? ""] ?? [];
  const groups = new Map<string, Map<string, unknown[]>>();
  rowOf.forEach((row, i) => {
    const column = columnOf[i] ?? "";
    const cells = groups.get(row) ?? new Map<string, unknown[]>();
    groups.set(row, cells);
    const cell = cells.get(column);
    if (cell) cell.push(values[i]);
    else cells.set(column, [values[i]]);
  });
  const columnIndex = new Map(columns.map((column, x) => [column, x]));
  const cells = [...groups].flatMap(([row, byColumn], y) =>
    [...byColumn].flatMap(([column, cell]) => {
      const value = aggregateValues(cell, options.aggregate ?? "sum");
      const x = columnIndex.get(column);
      return typeof value === "number" && Number.isFinite(value)
        ? [{ row, column, x, y, value }]
        : [];
    }),
  );

  const { colorOf, visualMap } = colorLegend(
    cells.map((c) => c.value),
    options,
    theme,
  );
  const axis = { type: "category", splitArea: { show: false } };
  return {
    ...base(theme),
    grid: gridOption(visualMap.show, options.legend?.position ?? "top"),
    tooltip: {
      ...tooltip(theme, options.tooltip),
      valueFormatter: (value: unknown) => formatNumber(value, options.format),
    },
    visualMap: { ...visualMap, dimension: 2 },
    xAxis: axisOption({ ...axis, data: columns }, options.xAxis, false, theme),
    yAxis: axisOption({ ...axis, data: rows, inverse: true }, options.yAxis, false, theme),
    series: [
      {
        id: "cells",
        type: "heatmap",
        encode: { x: 0, y: 1, value: 2, tooltip: 2 },
        data: cells.map(({ row, column, x, y, value }) => {
          const off = dimmed(selection, "rows", row) ?? dimmed(selection, "columns", column);
          const color = colorOf(value);
          // Dimmed by blending: ECharts would apply an opacity to the label too.
          const fill =
            (off && scaleColor(off, { min: theme.surface, max: color }, { min: 0, max: 1 })) ||
            color;
          return {
            name: `${row} › ${column}`,
            value: [x, y, value],
            channels: { rows: row, columns: column },
            visualMap: false,
            itemStyle: { color: fill },
            label: { color: textOn(fill) },
          };
        }),
        // Narrow cells have no room for a wider gap.
        itemStyle: {
          borderColor: theme.surface,
          ...(columns.length > 40
            ? { borderWidth: 1, borderRadius: 0 }
            : { borderWidth: 2, borderRadius: 4 }),
        },
        label: {
          show: options.dataLabels?.show ?? false,
          formatter: (p: { value: unknown[] }) =>
            formatNumber(p.value[2], options.dataLabels?.format ?? options.format),
        },
      },
    ],
  };
}

interface CandlestickOptions {
  candles?: { riseColor?: string; fallColor?: string };
  xAxis?: Axis;
  yAxis?: Axis;
  tooltip?: boolean;
}

export function candleColors(widget: Widget, theme: ResolvedTheme) {
  const { candles } = (widget.options ?? {}) as CandlestickOptions;
  const { rise, fall } = riseAndFall(theme);
  return { rise: candles?.riseColor ?? rise, fall: candles?.fallColor ?? fall };
}

/** Rows that make a candle, in the order of their dates, and why the others do not. */
export function readCandles(widget: Widget, frame: DataFrame) {
  const column = (channel: string) => frame.columns[widget.encoding?.[channel]?.field ?? ""] ?? [];
  const [dates, opens, highs, lows, closes] = ["date", "open", "high", "low", "close"].map(column);
  const candles: { date: unknown; time: number; prices: [number, number, number, number] }[] = [];
  let undated = 0;
  let incomplete = 0;
  let inconsistent = 0;
  for (let row = 0; row < frame.rowCount; row++) {
    const date = dates?.[row];
    const time = readDate(date)?.from;
    const [open, high, low, close] = [opens, highs, lows, closes].map((prices) => {
      const price = prices?.[row];
      return typeof price === "number" && Number.isFinite(price) ? price : undefined;
    });
    if (time === undefined) undated++;
    else if (open === undefined || high === undefined || low === undefined || close === undefined)
      incomplete++;
    else if (high < Math.max(open, close) || low > Math.min(open, close)) inconsistent++;
    else candles.push({ date, time, prices: [open, close, low, high] });
  }
  candles.sort((a, b) => a.time - b.time);
  return { candles, undated, incomplete, inconsistent };
}

/** Whether so many candles share this width (0 when unknown) that their bodies would not show. */
export function candlesAreThin(count: number, width: number): boolean {
  // Five pixels hold a body of four and a gap.
  // shortcut: assumes 60px of price labels, so long ones in a very narrow widget let candles overlap;
  // read the width of the plot from ECharts if that comes up.
  return width > 0 && (width - 60) / count < 5;
}

/**
 * One candle per row. Rises are hollow and falls filled, so that colour is not all there is.
 * Thin candles have no room for that: they are all drawn alike, and the widget says so.
 */
export function candlestickOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
  thin = false,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as CandlestickOptions;
  const { candles } = readCandles(widget, frame);
  const { rise, fall } = candleColors(widget, theme);
  const dateText = dateFormatter();
  const title = (channel: string) =>
    widget.encoding?.[channel]?.title ?? widget.encoding?.[channel]?.field ?? channel;
  return {
    ...base(theme),
    grid: gridOption(false, "top"),
    tooltip: {
      ...tooltip(theme, options.tooltip, "axis"),
      // ECharts also asks for the candle as a whole, as an empty list.
      valueFormatter: (v: unknown) =>
        Array.isArray(v) ? "" : formatNumber(v, options.yAxis?.format),
    },
    // Only periods with a candle: markets close on weekends.
    xAxis: axisOption(
      { type: "category", data: candles.map(({ date }) => dateText(date)) },
      options.xAxis,
      false,
      theme,
    ),
    yAxis: axisOption({ type: "value", scale: true }, options.yAxis, true, theme),
    series: [
      {
        id: "candles",
        type: "candlestick",
        dimensions: ["date", title("open"), title("close"), title("low"), title("high")],
        barMaxWidth: 24,
        barMinWidth: thin ? 1 : 4,
        // With the position in the data: without it ECharts would write it into this option.
        encode: { x: 0, y: [1, 2, 3, 4], tooltip: [1, 4, 3, 2] },
        // Large mode drops the bodies and what is dimmed.
        large: false,
        progressive: 0,
        itemStyle: {
          color: thin ? theme.mutedText : theme.surface,
          borderColor: thin ? theme.mutedText : rise,
          color0: thin ? theme.mutedText : fall,
          borderColor0: thin ? theme.mutedText : fall,
          borderColorDoji: theme.mutedText,
          borderWidth: 1.5,
        },
        data: candles.map(({ date, prices }, index) => {
          const text = valueText(date, theme.labels);
          const opacity = dimmed(selection, "date", text);
          return {
            value: [index, ...prices],
            channels: { date: text },
            ...(opacity === undefined ? {} : { itemStyle: { opacity } }),
          };
        }),
      },
    ],
  };
}

interface RegionMapOptions extends ColorScaleOptions {
  aggregate?: Parameters<typeof aggregateValues>[1];
  tooltip?: boolean;
}

/** Rows per region of a map, and the locations that are not on it. */
export function matchRegions(widget: Widget, frame: DataFrame, map: LoadedMap) {
  const locations = frame.columns[widget.encoding?.location?.field ?? ""] ?? [];
  const regions = new Map<string, number[]>();
  const unmatched = new Set<unknown>();
  locations.forEach((location, i) => {
    const name = map.region(location);
    if (name === undefined) unmatched.add(location);
    else if (regions.has(name)) regions.get(name)?.push(i);
    else regions.set(name, [i]);
  });
  return { regions, unmatched: [...unmatched] };
}

/** Region map: `value` aggregated per region, as colours; regions without a value are hatched. */
export function regionMapOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  map: LoadedMap,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as RegionMapOptions;
  const enc = widget.encoding ?? {};
  const locations = frame.columns[enc.location?.field ?? ""] ?? [];
  const values = frame.columns[enc.value?.field ?? ""] ?? [];
  const regions = [...matchRegions(widget, frame, map).regions].flatMap(([name, rows]) => {
    const value = aggregateValues(
      rows.map((i) => values[i]),
      options.aggregate ?? "sum",
    );
    // One region may be written in several ways ("ES", "Spain").
    const texts = [...new Set(rows.map((i) => valueText(locations[i], theme.labels)))];
    return typeof value === "number" && Number.isFinite(value) ? [{ name, value, texts }] : [];
  });
  const { colorOf, visualMap } = colorLegend(
    regions.map((r) => r.value),
    options,
    theme,
  );
  const byName = new Map(regions.map((r) => [r.name, r]));
  // Hatching, so that no colour of a scale can be taken for missing data.
  const line = scaleColor(0.35, { min: theme.surface, max: theme.mutedText }, { min: 0, max: 1 });
  const noData = {
    areaColor: theme.surface,
    decal: { color: line, dashArrayX: [1, 0], dashArrayY: [1, 3], rotation: -0.785 },
  };
  return {
    ...mapBase(theme),
    tooltip: {
      ...tooltip(theme, options.tooltip),
      // ECharts passes a missing value as NaN.
      valueFormatter: (value: unknown) =>
        Number.isNaN(value) ? "No data" : formatNumber(value, options.format),
    },
    // Colours are set per region: the scale must not colour the ones without data.
    // Zoomed in, the map runs under the scale.
    visualMap: { ...visualMap, seriesIndex: [], backgroundColor: theme.surface },
    series: [
      {
        type: "map",
        map: map.id,
        name: enc.value?.title ?? enc.value?.field,
        ...mapBox(visualMap.show, options.legend?.position ?? "top"),
        selectedMode: false,
        data: map.regions.map((name) => {
          const found = byName.get(name);
          const off =
            found && selection?.channel === "location" && !found.texts.some(selection.isSelected);
          const style = found
            ? { areaColor: colorOf(found.value), opacity: off ? DIMMED : 1 }
            : noData;
          return {
            name,
            value: found?.value ?? null,
            // Only regions with data can be clicked.
            ...(found ? { channels: { location: found.texts[0] ?? name } } : {}),
            itemStyle: style,
            emphasis: { itemStyle: style },
          };
        }),
        itemStyle: { borderColor: theme.mutedText, borderWidth: 0.3 },
        emphasis: {
          label: { show: false },
          itemStyle: { borderColor: theme.text, borderWidth: 1 },
        },
      },
    ],
  };
}

interface PinMapOptions extends Pick<CartesianOptions, "points" | "legend" | "seriesColors"> {
  labels?: { show?: boolean };
  format?: NumberFormat;
  tooltip?: boolean;
}

/** A finite number; numeric text counts, since one bad cell makes a CSV column text. */
function numeric(value: unknown): number | undefined {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

function degrees(value: unknown, limit: number): number | undefined {
  const n = numeric(value);
  return n !== undefined && Math.abs(n) <= limit ? n : undefined;
}

/** Rows of a pin map that can be drawn, and how many cannot: bad coordinates, or off the map. */
export function locatePins(widget: Widget, frame: DataFrame, map: LoadedMap) {
  const enc = widget.encoding ?? {};
  const lats = frame.columns[enc.latitude?.field ?? ""] ?? [];
  const lons = frame.columns[enc.longitude?.field ?? ""] ?? [];
  const [west, south, east, north] = map.bounds;
  const pins: { row: number; lon: number; lat: number }[] = [];
  let invalid = 0;
  let outside = 0;
  for (let row = 0; row < frame.rowCount; row++) {
    const lat = degrees(lats[row], 90);
    const lon = degrees(lons[row], 180);
    if (lat === undefined || lon === undefined) invalid++;
    else if (lon < west || lon > east || lat < south || lat > north) outside++;
    else pins.push({ row, lon, lat });
  }
  return { pins, invalid, outside };
}

/** Pin map: a circle per row, its area from `size` and its colour from `series`. */
export function pinMapOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  map: LoadedMap,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as PinMapOptions;
  const enc = widget.encoding ?? {};
  const column = (channel: string) =>
    enc[channel] ? (frame.columns[enc[channel].field] ?? []) : undefined;
  const labels = column("label");
  const groups = column("series");
  const sizes = column("size");
  const baseSize = options.points?.size ?? 10;
  const sizeOf = (row: number) => numeric(sizes?.[row]) ?? null;
  const { pins } = locatePins(widget, frame, map);
  const [west, , east] = map.bounds;
  const eastEnd = east - (east - west) / 10;
  const largest = pins.reduce((max, { row }) => Math.max(max, sizeOf(row) ?? 0), 0);
  const series = new Map<string, Record<string, unknown>[]>();
  // Larger pins first, so that they do not cover smaller ones.
  if (sizes) pins.sort((a, b) => (sizeOf(b.row) ?? 0) - (sizeOf(a.row) ?? 0));
  // Colours and legend follow the data, not the sizes.
  for (const group of groups ?? []) series.set(valueText(group, theme.labels), []);
  for (const { row, lon, lat } of pins) {
    const group = groups ? valueText(groups[row], theme.labels) : "";
    const label = labels && valueText(labels[row], theme.labels);
    const size = sizeOf(row);
    const off = dimmed(selection, "series", group) ?? dimmed(selection, "label", label ?? "") ?? 1;
    const point = {
      name: label ?? `${lat}, ${lon}`,
      value: sizes ? [lon, lat, size] : [lon, lat],
      channels: { ...(groups ? { series: group } : {}), ...(labels ? { label } : {}) },
      ...(sizes
        ? {
            symbolSize: Math.max(
              4,
              Math.sqrt(Math.max(0, size ?? 0) / (largest || 1)) * baseSize * 3,
            ),
          }
        : {}),
      // At the east end of the map there is no room on the right.
      ...(lon > eastEnd ? { label: { position: "left" } } : {}),
      itemStyle: { opacity: (options.points?.opacity ?? 0.8) * off },
    };
    const points = series.get(group);
    if (points) points.push(point);
    else series.set(group, [point]);
  }
  const legend = legendOption(
    groups ? options.legend : { show: false },
    groups ? series.size : 1,
    theme,
  );
  const position = options.legend?.position ?? "top";
  return {
    ...mapBase(theme),
    // Zoomed in, the map runs under the legend.
    legend: { ...legend, backgroundColor: theme.surface },
    tooltip: {
      ...tooltip(theme, options.tooltip),
      // ECharts passes a missing value as NaN.
      valueFormatter: (value: unknown) =>
        formatNumber(Number.isNaN(value) ? null : value, options.format),
    },
    geo: {
      map: map.id,
      ...mapBox(legend.show, position),
      silent: true,
      itemStyle: { areaColor: theme.gridline, borderColor: theme.surface, borderWidth: 0.5 },
    },
    series: [...series].slice(0, MAX_DRAWN).map(([name, data], index) => ({
      name,
      type: "scatter",
      coordinateSystem: "geo",
      symbolSize: baseSize,
      // Without a size, the name says it all.
      ...(sizes
        ? { encode: { tooltip: 2 } }
        : { encode: { tooltip: 0 }, tooltip: { valueFormatter: () => "" } }),
      data,
      itemStyle: {
        color: seriesColor(name, index, options, theme),
        borderColor: theme.surface,
        borderWidth: 1,
      },
      label: {
        show: labels !== undefined && options.labels?.show === true,
        position: "right",
        color: theme.text,
        textBorderColor: theme.surface,
        textBorderWidth: 2,
        // A function: ECharts would read "{c}" in a string as a template.
        formatter: ({ name }: { name: string }) => name,
      },
      labelLayout: { hideOverlap: true },
    })),
  };
}

/** Maps do not move by themselves: zooming and dragging would trail behind the pointer. */
const mapBase = (theme: ResolvedTheme) => ({ ...base(theme), animation: false });

/** Place of a map in its widget, as large as fits beside the legend. */
function mapBox(legendShown: boolean, position: string) {
  const beside = position === "left" || position === "right";
  return {
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    ...(legendShown ? { [position]: beside ? 64 : 28 } : {}),
    preserveAspect: "contain",
  };
}

interface RadarOptions {
  aggregate?: Parameters<typeof aggregateValues>[1];
  max?: number;
  fill?: boolean;
  format?: NumberFormat;
  legend?: CartesianOptions["legend"];
  seriesColors?: Record<string, string>;
  tooltip?: boolean;
}

/** Radar: one axis per measure, each with its own range unless `max` is set; a shape per series. */
export function radarOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as RadarOptions;
  const enc = widget.encoding ?? {};
  const measures = Object.keys(radarChartWidget.channels).flatMap((channel) => {
    const spec = channel === "series" ? undefined : enc[channel];
    return spec
      ? [{ name: spec.title ?? spec.field, column: frame.columns[spec.field] ?? [] }]
      : [];
  });
  const seriesColumn = enc.series ? (frame.columns[enc.series.field] ?? []) : undefined;
  const rowsOf = new Map<string, number[]>();
  for (let i = 0; i < frame.rowCount; i++) {
    const name = seriesColumn ? valueText(seriesColumn[i], theme.labels) : (widget.title ?? "All");
    const rows = rowsOf.get(name);
    if (rows) rows.push(i);
    else rowsOf.set(name, [i]);
  }
  const shapes = [...rowsOf].slice(0, MAX_DRAWN).map(([name, rows]) => ({
    name,
    values: measures.map(({ column }) => {
      const value = aggregateValues(
        rows.map((i) => column[i]),
        options.aggregate ?? "sum",
      );
      return typeof value === "number" ? value : null;
    }),
  }));
  // ECharts draws values past the end of an axis outside the chart.
  const highest = shapes.flatMap((s) => s.values).reduce<number>((a, b) => Math.max(a, b ?? 0), 0);
  const shared =
    options.max !== undefined && highest > options.max ? niceMax(highest) : options.max;
  const indicator = measures.map(({ name }, axis) => {
    const values = shapes.map((s) => s.values[axis] ?? 0);
    const low = values.reduce((a, b) => Math.min(a, b), 0);
    const high = values.reduce((a, b) => Math.max(a, b), 0);
    return {
      name,
      min: low < 0 ? -niceMax(-low) : 0,
      max: shared ?? (low < 0 && high === 0 ? 0 : niceMax(high)),
      nameTruncate: { maxWidth: 96 },
    };
  });
  const size = (values: (number | null)[]) =>
    values.reduce<number>((sum, v, axis) => sum + (v ?? 0) / (indicator[axis]?.max || 1), 0);
  const position = options.legend?.position ?? "top";
  const legend = {
    ...legendOption(options.legend, shapes.length, theme),
    data: shapes.map((s) => s.name),
    // A side legend starts at the top: axis names sit at mid-height.
    ...(position === "left" || position === "right" ? { top: 0 } : {}),
  };
  const shift = {
    top: ["50%", "57%"],
    bottom: ["50%", "45%"],
    left: ["60%", "52%"],
    right: ["40%", "52%"],
  };
  const line = { lineStyle: { color: theme.gridline } };
  return {
    ...base(theme),
    legend,
    tooltip: {
      ...tooltip(theme, options.tooltip),
      // ECharts passes a missing value as NaN.
      valueFormatter: (value: unknown) =>
        formatNumber(Number.isNaN(value) ? null : value, options.format),
    },
    radar: {
      indicator,
      center: legend.show ? shift[position] : ["50%", "52%"],
      radius: "58%",
      axisNameGap: 8,
      axisName: {
        color: theme.mutedText,
        // ECharts cannot wrap axis names itself.
        formatter: (name: string) => name.replace(/(.{6,}?)\s+/g, "$1\n"),
      },
      axisLine: line,
      splitLine: line,
      splitArea: { show: false },
    },
    series: [
      {
        id: "shapes",
        type: "radar",
        symbol: "circle",
        symbolSize: 6,
        emphasis: { focus: "self" },
        // Larger shapes first, so they do not cover smaller ones from the pointer.
        data: shapes
          .map((s, index) => ({ ...s, color: seriesColor(s.name, index, options, theme) }))
          .sort((a, b) => size(b.values) - size(a.values))
          .map(({ name, values, color }) => {
            const opacity = dimmed(selection, "series", name) ?? 1;
            return {
              name,
              value: values,
              channels: { series: name },
              itemStyle: { color, opacity },
              lineStyle: { color, width: 2.4, opacity },
              ...(options.fill === false ? {} : { areaStyle: { color, opacity: 0.15 * opacity } }),
            };
          }),
      },
    ],
  };
}

interface GaugeOptions {
  aggregate?: Parameters<typeof aggregateValues>[1];
  min?: number;
  max?: number;
  target?: number;
  format?: NumberFormat;
  color?: string;
  conditionalColors?: ColorRule[];
}

/** A round axis maximum above `value`: 1, 2 or 5 × a power of ten. */
export function niceMax(value: number): number {
  if (!(value > 0)) return 100;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((m) => m * power).find((m) => m >= value) ?? value;
}

/** Gauge: one aggregated value on a dial, an optional target marker. */
export function gaugeOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as GaugeOptions;
  const value = aggregateValues(
    frame.columns[widget.encoding?.value?.field ?? ""] ?? [],
    options.aggregate ?? "sum",
  );
  const numeric = typeof value === "number" ? value : 0;
  const min = options.min ?? 0;
  const max = options.max ?? niceMax(Math.max(numeric, options.target ?? 0));
  const colour =
    matchColorRule(value, options.conditionalColors) ??
    options.color ??
    theme.palette[0] ??
    "#bf452a";
  const track = theme.dark ? "#394a44" : "#e8e8e0";
  const formatted = formatNumber(value, options.format);
  const series: Record<string, unknown>[] = [
    {
      id: "value",
      type: "gauge",
      min,
      max,
      startAngle: 200,
      endAngle: -20,
      radius: "95%",
      center: ["50%", "60%"],
      progress: { show: true, roundCap: true, width: 15, itemStyle: { color: colour } },
      axisLine: { roundCap: true, lineStyle: { width: 15, color: [[1, track]] } },
      pointer: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: { show: false },
      anchor: { show: false },
      title: { show: false },
      detail: {
        valueAnimation: false,
        offsetCenter: [0, "0%"],
        fontSize: Math.min(29, Math.max(13, Math.floor(260 / formatted.length))),
        fontWeight: 600,
        color: theme.text,
        formatter: () => formatted,
      },
      data: [
        {
          value: numeric,
          name: widget.encoding?.value?.title ?? widget.encoding?.value?.field ?? "Value",
        },
      ],
    },
  ];
  if (options.target !== undefined) {
    // The target is drawn as a thin pointer on an invisible second dial.
    series.push({
      id: "target",
      type: "gauge",
      min,
      max,
      startAngle: 200,
      endAngle: -20,
      radius: "95%",
      center: ["50%", "60%"],
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: { show: false },
      detail: { show: false },
      title: { show: false },
      anchor: { show: false },
      pointer: {
        show: true,
        length: "22%",
        width: 3,
        offsetCenter: [0, "-78%"],
        itemStyle: { color: theme.text },
      },
      data: [{ value: options.target, name: "Target" }],
    });
  }
  return {
    ...base(theme),
    tooltip: { ...tooltip(theme), valueFormatter: (v: unknown) => formatNumber(v, options.format) },
    series,
  };
}
