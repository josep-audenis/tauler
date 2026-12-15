import {
  type ColorRule,
  type ColorScale,
  isUnset,
  type JsonValue,
  matchColorRule,
  type NumberFormat,
  scaleColor,
  type VariableValues,
  type Widget,
} from "@tauler/core";
import { aggregateValues, type DataFrame } from "@tauler/data";
import {
  type ComponentType,
  type CSSProperties,
  lazy,
  Suspense,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type ChartSelection,
  cartesianOption,
  comboOption,
  gaugeOption,
  pieOption,
  scatterOption,
} from "./chartOptions.js";
import { type ChartClick, EChart } from "./EChart.js";
import { formatNumber, type ResolvedTheme } from "./format.js";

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

/** Raw frame value whose text matches what a chart reports (category names are strings). */
function rawValue(frame: DataFrame, field: string, text: string): JsonValue {
  const found = frame.columns[field]?.find((v) => String(v) === text);
  return (found === undefined ? text : found) as JsonValue;
}

/** Click handler for chart widgets with an `interactions.click`, else undefined. */
function chartClick(
  { widget, frame, variables, setVariable }: WidgetRendererProps,
  multiple: boolean,
): ((point: ChartClick) => void) | undefined {
  const click = widget.interactions?.click;
  const field = click ? widget.encoding?.[click.channel]?.field : undefined;
  if (!click || !field || !frame || !setVariable) return undefined;
  return (point) => {
    const text =
      click.channel === "series"
        ? point.seriesName
        : (point.name ?? (Array.isArray(point.value) ? String(point.value[0]) : undefined));
    if (text === undefined) return;
    const value = rawValue(frame, field, text);
    setVariable(click.variable, toggledValue(variables?.[click.variable], value, multiple));
  };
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
  selection?: ChartSelection,
) => Record<string, unknown>;

/** What the chart's click interaction currently selects, for dimming the rest. */
function chartSelection(
  widget: Widget,
  current: JsonValue | undefined,
): ChartSelection | undefined {
  const click = widget.interactions?.click;
  if (!click || isUnset(current)) return undefined;
  // Charts report categories as text, so compare as text.
  const texts = new Set((Array.isArray(current) ? current : [current]).map((v) => String(v)));
  return { channel: click.channel, isSelected: (text) => texts.has(text) };
}

function chartRenderer(build: OptionBuilder): WidgetRenderer {
  // biome-ignore lint/correctness/noComponentHookFactories: called once per chart type at module load, never during render.
  return function ChartRenderer(props) {
    const { widget, frame, theme, variables } = props;
    const target = widget.interactions?.click?.variable;
    const current = target === undefined ? undefined : variables?.[target];
    const option = useMemo(
      () => (frame ? build(widget, frame, theme, chartSelection(widget, current)) : {}),
      [widget, frame, theme, current],
    );
    if (!frame || frame.rowCount === 0) return <p className="tauler-empty">No data</p>;
    const multiple = Array.isArray(current);
    return <EChart option={option} dark={theme.dark} onClick={chartClick(props, multiple)} />;
  };
}

export const LineChartRenderer = chartRenderer((w, f, t, s) => cartesianOption("line", w, f, t, s));
export const AreaChartRenderer = chartRenderer((w, f, t, s) => cartesianOption("area", w, f, t, s));
export const BarChartRenderer = chartRenderer((w, f, t, s) => cartesianOption("bar", w, f, t, s));
export const ComboChartRenderer = chartRenderer(comboOption);
export const ScatterChartRenderer = chartRenderer(scatterOption);
export const PieChartRenderer = chartRenderer(pieOption);
export const GaugeRenderer = chartRenderer(gaugeOption);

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
/** Tables with more rows than this render only the rows in view (plus OVERSCAN either side). */
export const TABLE_VIRTUAL_FROM = 100;
const OVERSCAN = 10;

/**
 * Which rows of a scrolling table to render. Row height is measured from a rendered row, so
 * density and font size need no configuration; until measured it is estimated.
 */
function useRowWindow(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const virtual = count > TABLE_VIRTUAL_FROM;
  const [view, setView] = useState({ top: 0, height: 600, row: 28 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!virtual || !el) return;
    const update = () => {
      const row = el.querySelector<HTMLElement>("tbody tr[aria-rowindex]")?.offsetHeight;
      setView((v) => {
        const next = { top: el.scrollTop, height: el.clientHeight || v.height, row: row || v.row };
        return next.top === v.top && next.height === v.height && next.row === v.row ? v : next;
      });
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [virtual]);
  if (!virtual) return { ref, virtual, start: 0, end: count, before: 0, after: 0 };
  const start = Math.max(0, Math.floor(view.top / view.row) - OVERSCAN);
  const end = Math.min(count, Math.ceil((view.top + view.height) / view.row) + OVERSCAN);
  return { ref, virtual, start, end, before: start * view.row, after: (count - end) * view.row };
}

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
  colorScales?: Record<string, ColorScale>;
}

/** Text colour readable on a #rrggbb background: whichever of white or dark text has more WCAG contrast (crossover near luminance 0.2). */
export function textOn(background: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(background.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0) < 0.2 ? "#ffffff" : "#1d2026";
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

export const TableRenderer: WidgetRenderer = ({ widget, frame, variables, setVariable }) => {
  const options = (widget.options ?? {}) as TableOptions;
  const shown = Math.min(frame?.rowCount ?? 0, options.maxRows ?? TABLE_DEFAULT_MAX_ROWS);
  const rows = useRowWindow(shown);
  if (!frame) return null;
  const click = widget.interactions?.click;
  // For tables the click "channel" is a column name.
  const clickColumn =
    click && setVariable && frame.columns[click.channel] ? click.channel : undefined;
  const current = click ? variables?.[click.variable] : undefined;
  const ranges = Object.fromEntries(
    Object.keys(options.colorScales ?? {}).map((c) => [c, numericRange(frame.columns[c])]),
  );
  const columns = options.columns ?? frame.fields.map((f) => f.name);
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
        aria-rowcount={rows.virtual ? shown + 1 : undefined}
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
          {spacer(rows.before)}
          {Array.from({ length: rows.end - rows.start }, (_, i) => {
            const row = rows.start + i;
            const key = clickColumn ? (frame.columns[clickColumn]?.[row] as JsonValue) : undefined;
            const select =
              click && clickColumn && setVariable && key !== undefined
                ? () =>
                    setVariable(click.variable, toggledValue(current, key, Array.isArray(current)))
                : undefined;
            return (
              <tr
                key={row}
                aria-rowindex={rows.virtual ? row + 2 : undefined}
                className={
                  [select && "tauler-clickable", row % 2 === 1 && "tauler-stripe"]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                aria-selected={select ? isSelected(current, key) : undefined}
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
                      {numeric.has(c)
                        ? formatNumber(value, options.numberFormat)
                        : formatCell(value)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {spacer(rows.after)}
        </tbody>
      </table>
      {frame.rowCount > shown && <p className="tauler-more">{frame.rowCount - shown} more rows</p>}
    </div>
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
export const MatrixRenderer: WidgetRenderer = ({ widget, frame, variables, setVariable }) => {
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
  const click = widget.interactions?.click;
  const current = click ? variables?.[click.variable] : undefined;
  const clickable = click?.channel === "rows" && setVariable !== undefined;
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
                {multiColumn ? formatCell(c) : (enc.values?.title ?? valuesField)}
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
            const select =
              clickable && click
                ? () =>
                    setVariable?.(click.variable, toggledValue(current, r, Array.isArray(current)))
                : undefined;
            return (
              <tr key={String(r)} aria-selected={select ? isSelected(current, r) : undefined}>
                <th scope="row">
                  {select ? (
                    <button type="button" className="tauler-matrix-row" onClick={select}>
                      {formatCell(r)}
                    </button>
                  ) : (
                    formatCell(r)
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
  style?: "list" | "dropdown" | "buttons" | "date-range";
  endVariable?: string;
  showAll?: boolean;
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
export const SlicerRenderer: WidgetRenderer = ({ widget, frame, variables, setVariable }) => {
  const o = (widget.options ?? {}) as SlicerOptions;
  const variable = o.variable;
  if (!variable) return <p className="tauler-empty tauler-incomplete">Choose a variable</p>;
  const current = variables?.[variable];
  const multiple = Array.isArray(current);
  const field = widget.encoding?.field?.field;
  const values = field && frame ? distinctValues(frame.columns[field]) : [];
  const label = widget.title || variable;
  const set = (value: JsonValue) => setVariable?.(variable, value);
  const pick = (value: JsonValue) => set(toggledValue(current, value, multiple));
  const showAll = o.showAll !== false;
  const disabled = !setVariable;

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
    return (
      <fieldset className="tauler-slicer tauler-slicer-range" aria-label={label}>
        {input(variable, "From")}
        {end ? (
          input(end, "To")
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
            {String(v)}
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
          {String(v)}
        </button>
      ))}
    </fieldset>
  );
};

export const builtinRenderers: WidgetRenderers = {
  "line-chart": LineChartRenderer,
  "area-chart": AreaChartRenderer,
  "bar-chart": BarChartRenderer,
  "combo-chart": ComboChartRenderer,
  "scatter-chart": ScatterChartRenderer,
  "pie-chart": PieChartRenderer,
  kpi: KpiRenderer,
  table: TableRenderer,
  matrix: MatrixRenderer,
  text: TextRenderer,
  gauge: GaugeRenderer,
  slicer: SlicerRenderer,
};
