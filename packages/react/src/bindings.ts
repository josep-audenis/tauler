import {
  bindingName,
  type DashboardDocument,
  type EncodingChannel,
  type NumberFormat,
  optionsJsonSchema,
  periodName,
  type Transform,
  truncateDate,
  type Widget,
  type WidgetDefinition,
} from "@tauler/core";
import { applyTransforms, type DataFrame } from "@tauler/data";

export type FieldInfo = NonNullable<DashboardDocument["datasets"][string]["fieldInfo"]>;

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

/** Channel whose values the value axis, or its labels, show. */
const VALUE_AXIS: Record<string, string> = {
  "box-plot": "value",
  "waterfall-chart": "value",
  histogram: "measure",
  "candlestick-chart": "close",
};

const optionKeys = new WeakMap<WidgetDefinition, Set<string>>();
/** Whether a widget type has an option. */
function hasOption(def: WidgetDefinition | undefined, key: string): boolean {
  if (!def) return false;
  let keys = optionKeys.get(def);
  if (!keys) {
    keys = new Set(Object.keys(optionsJsonSchema(def).properties ?? {}));
    optionKeys.set(def, keys);
  }
  return keys.has(key);
}

/**
 * The widget with the formats of its fields filled in where it has none of its own. A count of a
 * field is not one of its values, so it does not take the field's format.
 */
export function withFieldFormats(
  widget: Widget,
  info: FieldInfo | undefined,
  def: WidgetDefinition | undefined,
): Widget {
  if (!info || !Object.values(info).some((f) => f.format)) return widget;
  const options = widget.options ?? {};
  const formatOf = (channel: string): NumberFormat | undefined => {
    const b = widget.encoding?.[channel];
    const counts = /^count/.test(String(b?.aggregate ?? options.aggregate));
    return b && !counts ? info[b.field]?.format : undefined;
  };
  /** An option group (an axis, the labels) with a default format. */
  const group = (key: string, format: NumberFormat | undefined) =>
    format && hasOption(def, key)
      ? { [key]: { format, ...(options[key] as object | undefined) } }
      : {};
  const filled = (own: Record<string, unknown>) =>
    ({ ...widget, options: { ...options, ...own } }) as Widget;

  switch (widget.type) {
    case "table":
      return filled({
        columnFormats: {
          ...Object.fromEntries(
            Object.entries(info).flatMap(([field, f]) => (f.format ? [[field, f.format]] : [])),
          ),
          ...(options.columnFormats as object | undefined),
        },
      });
    case "kpi":
      return filled(group("value", formatOf("value")));
    case "line-chart":
    case "area-chart":
    case "bar-chart":
    case "scatter-chart":
    case "combo-chart":
    case "box-plot":
    case "waterfall-chart":
    case "histogram":
    case "candlestick-chart": {
      const format = formatOf(VALUE_AXIS[widget.type] ?? "y");
      const x =
        widget.type === "histogram"
          ? info[widget.encoding?.value?.field ?? ""]?.format
          : widget.type === "scatter-chart"
            ? formatOf("x")
            : undefined;
      return filled({
        ...group("yAxis", format),
        ...group("xAxis", x),
        ...group("y2Axis", formatOf("y2")),
        // Both measures of a combo chart share the format of their labels.
        ...(widget.type === "combo-chart" ? {} : group("dataLabels", format)),
      });
    }
    default: {
      const channel = ["value", "values", "size"].find((c) => widget.encoding?.[c]);
      const format = channel && formatOf(channel);
      // The axes of a radar chart share one format.
      const shared = Object.keys(widget.encoding ?? {}).every(
        (c) => !/^value\d$/.test(c) || JSON.stringify(formatOf(c)) === JSON.stringify(format),
      );
      if (!format || !shared) return widget;
      return filled({
        ...group("dataLabels", format),
        ...(hasOption(def, "format") && options.format === undefined ? { format } : {}),
      });
    }
  }
}
