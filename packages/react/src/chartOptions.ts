import {
  type ColorRule,
  type EncodingType,
  matchColorRule,
  type NumberFormat,
  type Widget,
} from "@tauler/core";
import { aggregateValues, type DataFrame, type LogicalType } from "@tauler/data";
import { formatNumber, type ResolvedTheme, type ValueLabels, valueText } from "./format.js";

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
    orient: vertical ? "vertical" : "horizontal",
    [position]: 0,
    ...(vertical ? { top: "middle" } : {}),
    textStyle: { color: theme.mutedText },
  };
}

/** Room for the legend so it never overlaps the plot. */
function gridOption(legendShown: boolean, position: string) {
  const pad: Record<string, number> = { left: 8, right: 16, top: 12, bottom: 8 };
  if (legendShown)
    pad[position] =
      (pad[position] ?? 0) +
      (position === "left" || position === "right" ? 90 : position === "bottom" ? 36 : 24);
  return pad;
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
      hideOverlap: true,
      ...(axis?.labelRotate ? { rotate: axis.labelRotate } : {}),
      ...(isValue
        ? { formatter: (v: number) => formatNumber(v, axis?.format ?? { style: "compact" }) }
        : {}),
    },
    splitLine: { show: axis?.gridlines ?? isValue, lineStyle: { color: theme.gridline } },
    ...(isValue && axis?.min !== undefined ? { min: axis.min } : {}),
    ...(isValue && axis?.max !== undefined ? { max: axis.max } : {}),
  };
}

function seriesColor(
  name: string,
  index: number,
  options: CartesianOptions,
  theme: ResolvedTheme,
): string {
  return options.seriesColors?.[name] ?? theme.palette[index % theme.palette.length] ?? "#3b6fd8";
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
  return order.map((name) => ({ name, points: points.get(name) ?? [] }));
}

function base(theme: ResolvedTheme) {
  return {
    backgroundColor: "transparent",
    animation: false,
    textStyle: theme.fontFamily ? { fontFamily: theme.fontFamily } : {},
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
            smooth: options.line?.smooth ?? false,
            lineStyle: {
              width: options.line?.width ?? 2,
              color: colour,
              ...(seriesOpacity ? { opacity: seriesOpacity } : {}),
            },
            showSymbol:
              options.line?.markers === "always" ||
              (options.line?.markers !== "never" && frame.rowCount <= 60),
            ...(area || options.line?.area
              ? {
                  areaStyle: {
                    opacity: (options.line?.opacity ?? (area ? 0.35 : 0.15)) * (seriesOpacity ?? 1),
                  },
                }
              : {}),
          }
        : options.bars?.maxWidth
          ? { barMaxWidth: options.bars.maxWidth }
          : {};
    return {
      name,
      type: kind,
      data,
      itemStyle: {
        color: colour,
        ...(kind === "bar" && options.bars?.radius ? { borderRadius: options.bars.radius } : {}),
        ...(seriesOpacity ? { opacity: seriesOpacity } : {}),
      },
      ...typeSpecific,
      ...(stacked ? { stack: "total" } : {}),
      label: {
        show: labels?.show ?? false,
        position: kind === "bar" && stacked ? "inside" : "top",
        color: theme.text,
        formatter: (p: { value: unknown }) =>
          formatNumber(
            Array.isArray(p.value) ? p.value[1] : p.value,
            labels?.format ?? { style: "compact" },
          ),
      },
    };
  });

  const legend = legendOption(options.legend, series.length, theme);
  const horizontal = kind === "bar" && options.bars?.horizontal === true;
  const categoryAxis = axisOption(
    temporal ? { type: "time" } : { type: "category", data: categories ?? [] },
    options.xAxis,
    false,
    theme,
  );
  const valueAxis = axisOption({ type: "value" }, options.yAxis, true, theme);
  return {
    ...base(theme),
    grid: gridOption(legend.show, options.legend?.position ?? "top"),
    tooltip: {
      show: options.tooltip ?? true,
      trigger: "axis",
      valueFormatter: (v: unknown) => formatNumber(v, options.yAxis?.format),
    },
    legend,
    xAxis: horizontal ? valueAxis : categoryAxis,
    yAxis: horizontal ? categoryAxis : valueAxis,
    series,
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
      name: columnName,
      type: "bar",
      data: sums(enc.y?.field).map((value, i) => {
        const opacity = dimmed(selection, "x", categories[i] ?? "");
        return opacity === undefined ? value : { value, itemStyle: { opacity } };
      }),
      itemStyle: {
        color: seriesColor(columnName, 0, options, theme),
        ...(options.combo?.radius ? { borderRadius: options.combo.radius } : {}),
      },
      label,
    },
    {
      name: lineName,
      type: "line",
      yAxisIndex: secondary ? 1 : 0,
      data: sums(enc.y2?.field),
      smooth: options.combo?.smooth ?? false,
      lineStyle: { width: 2, color: seriesColor(lineName, 1, options, theme) },
      itemStyle: { color: seriesColor(lineName, 1, options, theme) },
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
      show: options.tooltip ?? true,
      trigger: "axis",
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
    name,
    type: "scatter",
    data: points,
    symbolSize: sizes
      ? (v: unknown[]) => Math.max(3, (Number(v[2]) / maxSize) * baseSize * 2.5)
      : baseSize,
    itemStyle: {
      color: seriesColor(name, index, options, theme),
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
    tooltip: { show: options.tooltip ?? true, trigger: "item" },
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
  "category-percent": "{b}: {d}%",
};

export function pieOption(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  selection?: ChartSelection,
): Record<string, unknown> {
  const options = (widget.options ?? {}) as PieOptions;
  const categories = frame.columns[widget.encoding?.category?.field ?? ""] ?? [];
  const values = frame.columns[widget.encoding?.value?.field ?? ""] ?? [];
  const sums = new Map<string, number>();
  for (let i = 0; i < frame.rowCount; i++) {
    const v = values[i];
    const key = valueText(categories[i], theme.labels);
    if (typeof v === "number") sums.set(key, (sums.get(key) ?? 0) + v);
  }
  const data = [...sums].map(([name, value], index) => ({
    name,
    value,
    itemStyle: {
      color: options.seriesColors?.[name] ?? theme.palette[index % theme.palette.length],
      ...(dimmed(selection, "category", name) ? { opacity: DIMMED } : {}),
    },
  }));
  if (options.slices?.sort === "asc") data.sort((a, b) => a.value - b.value);
  if (options.slices?.sort === "desc") data.sort((a, b) => b.value - a.value);
  const donut = options.slices?.donut ?? false;
  return {
    ...base(theme),
    tooltip: { show: options.tooltip ?? true, trigger: "item" },
    legend: {
      ...legendOption(options.legend, data.length, theme),
      show: options.legend?.show ?? false,
    },
    series: [
      {
        type: "pie",
        radius: donut ? [`${options.slices?.innerRadius ?? 50}%`, "72%"] : [0, "72%"],
        center: ["50%", "52%"],
        data,
        label: {
          show: options.labels?.show ?? true,
          position: options.labels?.position ?? "outside",
          formatter: PIE_LABELS[options.labels?.content ?? "category-percent"],
          color: theme.text,
        },
        itemStyle: { borderColor: theme.dark ? "#181b20" : "#ffffff", borderWidth: 1 },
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
    "#3b6fd8";
  const track = theme.dark ? "#2a2f37" : "#e6e9ef";
  const series: Record<string, unknown>[] = [
    {
      type: "gauge",
      min,
      max,
      startAngle: 200,
      endAngle: -20,
      radius: "95%",
      center: ["50%", "60%"],
      progress: { show: true, width: 14, itemStyle: { color: colour } },
      axisLine: { lineStyle: { width: 14, color: [[1, track]] } },
      pointer: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: { show: false },
      anchor: { show: false },
      title: { show: false },
      detail: {
        valueAnimation: false,
        offsetCenter: [0, "0%"],
        fontSize: 26,
        fontWeight: 600,
        color: theme.text,
        formatter: () => formatNumber(value, options.format),
      },
      data: [{ value: numeric }],
    },
  ];
  if (options.target !== undefined) {
    // The target is drawn as a thin pointer on an invisible second dial.
    series.push({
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
      data: [{ value: options.target }],
    });
  }
  return { ...base(theme), series };
}
