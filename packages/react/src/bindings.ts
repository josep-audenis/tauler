import {
  type DashboardDocument,
  type NumberFormat,
  optionsJsonSchema,
  type Widget,
  type WidgetDefinition,
} from "@tauler/core";

export type FieldInfo = NonNullable<DashboardDocument["datasets"][string]["fieldInfo"]>;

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
