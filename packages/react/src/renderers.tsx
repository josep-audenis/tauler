import { type ColorRule, matchColorRule, type NumberFormat, type Widget } from "@tauler/core";
import { aggregateValues, type DataFrame } from "@tauler/data";
import { type ComponentType, type CSSProperties, useMemo } from "react";
import { cartesianOption, pieOption, scatterOption } from "./chartOptions.js";
import { EChart } from "./EChart.js";
import { formatNumber, type ResolvedTheme } from "./format.js";

export interface WidgetRendererProps {
  id: string;
  widget: Widget;
  /** The widget's dataset result; undefined for widgets without a dataset. Fields already checked. */
  frame: DataFrame | undefined;
  theme: ResolvedTheme;
}

export type WidgetRenderer = ComponentType<WidgetRendererProps>;
export type WidgetRenderers = Readonly<Record<string, WidgetRenderer>>;

/** Table cells: never HTML, nested values as JSON, nulls visible. */
export function formatCell(value: unknown, format?: NumberFormat): string {
  return formatNumber(value, format);
}

type OptionBuilder = (
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
) => Record<string, unknown>;

function chartRenderer(build: OptionBuilder): WidgetRenderer {
  // biome-ignore lint/correctness/noComponentHookFactories: called once per chart type at module load, never during render.
  return function ChartRenderer({ widget, frame, theme }) {
    const option = useMemo(
      () => (frame ? build(widget, frame, theme) : {}),
      [widget, frame, theme],
    );
    if (!frame || frame.rowCount === 0) return <p className="tauler-empty">No data</p>;
    return <EChart option={option} dark={theme.dark} />;
  };
}

export const LineChartRenderer = chartRenderer((w, f, t) => cartesianOption("line", w, f, t));
export const BarChartRenderer = chartRenderer((w, f, t) => cartesianOption("bar", w, f, t));
export const ScatterChartRenderer = chartRenderer(scatterOption);
export const PieChartRenderer = chartRenderer(pieOption);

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
}

export const KpiRenderer: WidgetRenderer = ({ widget, frame }) => {
  const options = (widget.options ?? {}) as KpiOptions;
  const field = widget.encoding?.value?.field ?? "";
  const aggregate = options.aggregate ?? "sum";
  const value = aggregateValues(frame?.columns[field] ?? [], aggregate);
  const colour = matchColorRule(value, options.conditionalColors) ?? options.value?.color;
  const align = options.value?.align ?? "left";
  const valueStyle: CSSProperties = {
    ...(colour ? { color: colour } : {}),
    ...(options.value?.fontSize ? { fontSize: options.value.fontSize } : {}),
  };
  return (
    <div
      className="tauler-kpi"
      style={{
        alignItems: { left: "flex-start", center: "center", right: "flex-end" }[align],
        textAlign: align,
      }}
    >
      <span className="tauler-kpi-value" style={valueStyle}>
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
    </div>
  );
};

/** Rows rendered before "N more". shortcut: no virtualization; add it when tables need thousands of rows. */
export const TABLE_DEFAULT_MAX_ROWS = 200;

interface TableOptions {
  columns?: string[];
  maxRows?: number;
  grid?: {
    density?: "compact" | "normal" | "comfortable";
    striped?: boolean;
    gridlines?: boolean;
    fontSize?: number;
  };
  header?: { background?: string; color?: string; bold?: boolean };
  numberFormat?: NumberFormat;
  conditionalColors?: Record<string, ColorRule[]>;
}

export const TableRenderer: WidgetRenderer = ({ widget, frame }) => {
  if (!frame) return null;
  const options = (widget.options ?? {}) as TableOptions;
  const columns = options.columns ?? frame.fields.map((f) => f.name);
  const shown = Math.min(frame.rowCount, options.maxRows ?? TABLE_DEFAULT_MAX_ROWS);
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
    <div className="tauler-table-wrap">
      <table
        className="tauler-table"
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
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: shown }, (_, row) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity; order is the data's.
            <tr key={row}>
              {columns.map((c) => {
                const value = frame.columns[c]?.[row];
                const colour = matchColorRule(value, options.conditionalColors?.[c]);
                return (
                  <td
                    key={c}
                    className={numeric.has(c) ? "tauler-num" : undefined}
                    style={colour ? { color: colour } : undefined}
                  >
                    {numeric.has(c) ? formatNumber(value, options.numberFormat) : formatCell(value)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {frame.rowCount > shown && <p className="tauler-more">{frame.rowCount - shown} more rows</p>}
    </div>
  );
};

interface TextOptions {
  content?: string;
  fontSize?: number;
  color?: string;
  align?: "left" | "center" | "right";
  bold?: boolean;
}

/** Plain text only: React escapes it, so documents cannot inject markup. */
export const TextRenderer: WidgetRenderer = ({ widget }) => {
  const o = (widget.options ?? {}) as TextOptions;
  const style: CSSProperties = {
    ...(o.fontSize ? { fontSize: o.fontSize } : {}),
    ...(o.color ? { color: o.color } : {}),
    ...(o.align ? { textAlign: o.align } : {}),
    ...(o.bold ? { fontWeight: 600 } : {}),
  };
  return (
    <p className="tauler-text" style={style}>
      {String(o.content ?? "")}
    </p>
  );
};

export const builtinRenderers: WidgetRenderers = {
  "line-chart": LineChartRenderer,
  "bar-chart": BarChartRenderer,
  "scatter-chart": ScatterChartRenderer,
  "pie-chart": PieChartRenderer,
  kpi: KpiRenderer,
  table: TableRenderer,
  text: TextRenderer,
};
