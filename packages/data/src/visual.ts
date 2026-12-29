import {
  type AggregateOperation,
  bindingName,
  type EncodingChannel,
  isoDate,
  periodName,
  type Transform,
  truncateDate,
  type Widget,
  type WidgetDefinition,
} from "@tauler/core";
import { type DataFrame, type Row, toRows } from "./frame.js";
import { aggregateValues, applyTransforms } from "./transforms.js";

/** Visuals with x on a time axis unless their document says it holds categories. */
const TIME_AXIS = new Set(["line-chart", "area-chart"]);

/**
 * Apply what a widget's bindings say about its rows: dates become the periods of their `timeUnit`,
 * and rows that share every category are combined with each measure's `aggregate`. The result binds
 * to the new columns, so renderers need to know nothing about it. Unchanged without such settings.
 */
export function groupRows(
  widget: Widget,
  frame: DataFrame,
  def: WidgetDefinition | undefined,
): { widget: Widget; frame: DataFrame } {
  const bindings = Object.entries(widget.encoding ?? {});
  const using = (setting: "timeUnit" | "aggregate") =>
    bindings.filter(([channel, b]) => b[setting] && def?.channels[channel]?.[setting]);
  const periods = using("timeUnit");
  if (!def || periods.length + using("aggregate").length === 0) return { widget, frame };

  const bound: Record<string, EncodingChannel> = { ...widget.encoding };
  const free = (name: string, taken: { name: string }[]): string =>
    taken.some((f) => f.name === name) ? free(`${name} `, taken) : name;
  /** Bind a channel to a column of the result, still named after the field it comes from. */
  const rebind = (channel: string, b: EncodingChannel, field: string) => {
    bound[channel] = { ...b, field, title: b.title ?? bindingName(b.field, b) };
    return field;
  };

  const fields = [...frame.fields];
  const columns: Record<string, readonly unknown[]> = { ...frame.columns };
  for (const [channel, b] of periods) {
    const unit = b.timeUnit;
    if (!unit) continue;
    const onAxis = channel === "x" && (b.type ? b.type === "temporal" : TIME_AXIS.has(widget.type));
    const name = rebind(channel, b, free(`${b.field} (${unit})`, fields));
    fields.push({ name, type: onAxis ? "date" : "string", nullable: true });
    columns[name] = (frame.columns[b.field] ?? []).map((v) =>
      onAxis ? truncateDate(unit, v) : periodName(unit, v),
    );
  }

  const steps: Transform[] = [];
  const isMeasure = (channel: string) => def.channels[channel]?.aggregate === true;
  if (bindings.some(([channel]) => isMeasure(channel))) {
    const groupBy = Object.entries(bound).flatMap(([c, b]) => (isMeasure(c) ? [] : [b.field]));
    const taken = groupBy.map((name) => ({ name }));
    steps.push({
      type: "aggregate",
      groupBy: [...new Set(groupBy)],
      measures: bindings
        .filter(([channel]) => isMeasure(channel))
        .map(([channel, b]) => {
          const as = rebind(channel, b, free(bindingName(b.field, b), taken));
          taken.push({ name: as });
          return { field: b.field, operation: b.aggregate ?? "sum", as };
        }),
    });
  }
  const by = periods.map(([channel]) => ({ field: bound[channel]?.field ?? "" }));
  if (by.length > 0) steps.push({ type: "sort", by });
  const grouped = applyTransforms({ ...frame, fields, columns } as DataFrame, steps);
  return {
    widget: { ...widget, encoding: bound },
    frame: frame.metadata ? { ...grouped, metadata: frame.metadata } : grouped,
  };
}

/**
 * Ranges of a histogram from the `bin` transform, and the number of rows that are in none.
 * Throws a BinWidthError when the width of the ranges is too small for the values.
 */
export function histogramRanges(widget: Widget, frame: DataFrame) {
  const { bins, width, aggregate } = (widget.options ?? {}) as {
    bins?: number;
    width?: number;
    aggregate?: AggregateOperation;
  };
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

export interface Box<T> {
  category: T;
  /** Undefined when no row of the category has a number. */
  spread?: {
    count: number;
    /** Ends of the whiskers and the quartiles between them: low, Q1, median, Q3, high. */
    ends: [number, number, number, number, number];
    /** Lowest first. */
    outliers: number[];
  };
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Spread of `value` per category. Quartiles interpolate between the two nearest values, as
 * percentile_cont in SQL and QUARTILE.INC in spreadsheets do. Whiskers reach the furthest values
 * within 1.5 times the height of the box from it (Tukey); values beyond them are outliers.
 */
export function boxes<T>(
  widget: Widget,
  frame: DataFrame,
  /** What tells categories apart: the text a chart gives them, say. */
  read: (category: unknown) => T,
): Box<T>[] {
  const values = frame.columns[widget.encoding?.value?.field ?? ""] ?? [];
  const groups = new Map<T, number[]>();
  (frame.columns[widget.encoding?.category?.field ?? ""] ?? []).forEach((category, i) => {
    const key = read(category);
    const group = groups.get(key) ?? [];
    groups.set(key, group);
    const v = values[i];
    if (isNumber(v)) group.push(v);
  });
  return [...groups].map(([category, group]) => {
    if (group.length === 0) return { category };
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
      category,
      spread: {
        count: sorted.length,
        ends: [low, q1, median, q3, high],
        outliers: sorted.filter((v) => !isInside(v)),
      },
    };
  });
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

/**
 * What a KPI or a gauge shows: its value and, for a KPI that compares periods, the one of the period
 * before (null when there is none) with the dates of both.
 */
export function headline(
  widget: Widget,
  frame: DataFrame | undefined,
): { value: unknown; previous?: unknown; windows?: ReturnType<typeof periodWindows> } {
  const options = (widget.options ?? {}) as {
    aggregate?: AggregateOperation;
    comparison?: { period?: ComparisonPeriod };
  };
  const { value, date } = widget.encoding ?? {};
  const values = frame?.columns[value?.field ?? ""] ?? [];
  const combine = (some: readonly unknown[]) =>
    aggregateValues([...some], options.aggregate ?? "sum");
  const period = date && options.comparison?.period;
  if (!period) return { value: combine(values) };
  const windows = periodWindows(period);
  const dates = frame?.columns[date.field];
  const within = ([start, end]: [string, string]) =>
    values.filter((_, i) => {
      const d = dates?.[i];
      if (typeof d !== "string") return false;
      const day = d.slice(0, 10);
      return day >= start && day < end;
    });
  return {
    value: combine(within(windows.current)),
    previous: combine(within(windows.previous)),
    windows,
  };
}

/** Category channels of the visuals that combine every other one with their `aggregate` option. */
const CATEGORIES: Record<string, readonly string[]> = {
  heatmap: ["rows", "columns"],
  matrix: ["rows", "columns"],
  "radar-chart": ["series"],
  // shortcut: the map draws "ES" and "Spain" as one region, here they stay two rows; match names through the
  // map file when data that mixes them turns up.
  "region-map": ["location"],
};

/** Visuals that leave out what does not add up to more than zero. */
const ABOVE_ZERO = new Set(["treemap", "sunburst", "sankey"]);

export interface VisualValues {
  /** One row per thing drawn: a bar, a slice, a cell, a point. Null is where nothing is drawn. */
  rows: Row[];
  /** Totals the visual adds: a total of everything has no category. */
  totals?: Row[];
}

/**
 * The numbers a visual shows, for readers that cannot see it: its rows, grouped and combined as its
 * renderer does, without rounding. A visual that draws each row gives the fields it draws.
 */
export function visualValues(
  widget: Widget,
  frame: DataFrame,
  def: WidgetDefinition | undefined,
): VisualValues {
  const options = (widget.options ?? {}) as {
    aggregate?: AggregateOperation;
    columns?: string[];
    target?: number;
    comparison?: { target?: number };
    total?: { show?: boolean };
    totals?: boolean;
  };
  if (widget.type === "kpi" || widget.type === "gauge") {
    const { windows: _, ...numbers } = headline(widget, frame);
    const target = widget.type === "kpi" ? options.comparison?.target : options.target;
    return { rows: [{ ...numbers, ...(target === undefined ? {} : { target }) }] };
  }
  if (widget.type === "histogram") return { rows: histogramRanges(widget, frame).ranges };

  const bound = groupRows(widget, frame, def);
  const encoding = bound.widget.encoding ?? {};
  const fields = (channels: string[]) => [
    ...new Set(channels.flatMap((c) => encoding[c]?.field ?? [])),
  ];
  if (widget.type === "box-plot")
    return {
      rows: boxes(bound.widget, bound.frame, (category) => category).map(({ category, spread }) => {
        const [low, q1, median, q3, high] = spread?.ends ?? [];
        return {
          [fields(["category"])[0] ?? "category"]: category,
          ...(spread
            ? { low, q1, median, q3, high, outliers: spread.outliers.length }
            : { median: null }),
        };
      }),
    };

  const channels = Object.keys(encoding);
  const categories = CATEGORIES[widget.type];
  const measures = channels.filter((c) =>
    categories ? !categories.includes(c) : def?.channels[c]?.aggregate,
  );
  const x = encoding.x;
  const onTimeAxis = x?.type
    ? x.type === "temporal" && widget.type !== "combo-chart"
    : TIME_AXIS.has(widget.type) &&
      /^(date|timestamp)$/.test(bound.frame.fields.find((f) => f.name === x?.field)?.type ?? "");
  if (measures.length === 0 || onTimeAxis) {
    const shown = widget.type === "table" ? (options.columns ?? []) : fields(channels);
    const along = onTimeAxis ? x?.field : encoding.date?.field;
    return {
      rows: toRows(
        applyTransforms(bound.frame, [
          ...(along ? [{ type: "sort" as const, by: [{ field: along }] }] : []),
          ...(shown.length > 0 ? [{ type: "select" as const, fields: shown }] : []),
        ]),
      ),
    };
  }

  const keys = channels.filter((c) => !measures.includes(c));
  const operation = categories ? (options.aggregate ?? "sum") : "sum";
  const names = fields(keys);
  const combined = measures.map((c) => {
    const field = encoding[c]?.field ?? "";
    let as = bindingName(field, { aggregate: operation });
    while (names.includes(as)) as += " ";
    names.push(as);
    return { field, operation, as };
  });
  const by = (...groups: string[]) =>
    toRows(
      applyTransforms(bound.frame, [
        { type: "aggregate", groupBy: fields(groups), measures: combined },
      ]),
    );
  const [value = ""] = combined.map((m) => m.as);
  const rows = by(...keys);
  if (ABOVE_ZERO.has(widget.type)) {
    const [from = "", to = ""] = fields(["from", "to"]);
    return {
      rows: rows.filter(
        (r) => Number(r[value]) > 0 && (widget.type !== "sankey" || r[from] !== r[to]),
      ),
    };
  }
  if (widget.type === "matrix" && options.totals !== false)
    return { rows, totals: encoding.columns ? [...by("rows"), ...by("columns"), ...by()] : by() };
  if (widget.type === "waterfall-chart" && options.total?.show !== false)
    return { rows, totals: by() };
  return { rows };
}
