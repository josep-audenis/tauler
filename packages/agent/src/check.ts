import {
  type Dashboard,
  issue,
  pointer,
  type TaulerIssue,
  validateReferences,
  validateWidgetFields,
  type Widget,
  type WidgetDefinition,
} from "@tauler/core";
import type { DataFrame, DatasetProvider, Field } from "@tauler/data";

export interface DashboardCheck {
  /** True when nothing would keep a widget from showing its data. */
  ok: boolean;
  datasets: Record<
    string,
    | { rowCount: number; truncated: boolean; fields: Record<string, string> }
    | { errors: TaulerIssue[] }
  >;
  /** What a viewer would see go wrong, as issues whose path names the widget. */
  problems: TaulerIssue[];
}

/**
 * Run every dataset as a viewer would and report what would not show: failing queries, fields a
 * dataset does not have or of a type their channel cannot draw, empty results, incomplete widgets.
 */
export async function checkDashboard(
  provider: DatasetProvider,
  dashboard: Dashboard,
  options: { variables?: Record<string, unknown>; timeoutMs?: number } = {},
): Promise<DashboardCheck> {
  const doc = dashboard.document;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const signal = AbortSignal.timeout(timeoutMs);
  const results = new Map(
    await Promise.all(
      Object.keys(doc.datasets).map(async (id) => {
        const result = await provider
          .runDataset(doc, id, {
            signal,
            ...(options.variables ? { variables: options.variables } : {}),
          })
          .catch((e: unknown) => ({
            ok: false as const,
            errors: [issue("PROVIDER_ERROR", e instanceof Error ? e.message : String(e), "")],
          }));
        // One limit for every dataset, where a viewer runs a page at a time: not the query's fault.
        if (!result.ok && signal.aborted)
          result.errors = [
            issue("TIMEOUT", `The check stopped after ${timeoutMs / 1000} s, before it ended.`, ""),
          ];
        return [id, result] as const;
      }),
    ),
  );

  const problems = validateReferences(doc, dashboard.widgets);
  for (const [id, widget] of Object.entries(doc.widgets)) {
    const result = widget.dataset ? results.get(widget.dataset) : undefined;
    if (!result) continue; // no data to show, or already reported as missing
    const path = `${pointer("widgets", id)}/dataset`;
    if (!result.ok) {
      const why = result.errors.map((e) => e.message).join(" ");
      problems.push(
        issue("DATASET_FAILED", `Widget "${id}": "${widget.dataset}" failed. ${why}`, path),
      );
    } else if (result.frame.rowCount === 0) {
      problems.push(
        issue(
          "EMPTY_DATASET",
          `Widget "${id}": "${widget.dataset}" has no rows.`,
          path,
          undefined,
          "warning",
        ),
      );
    } else {
      const names = result.frame.fields.map((f) => f.name);
      problems.push(
        ...validateWidgetFields(id, widget, names),
        ...columnProblems(id, widget, names),
        ...typeProblems(id, widget, dashboard.widgets.get(widget.type), result.frame),
      );
    }
  }
  return {
    ok: problems.length === 0 && [...results.values()].every((r) => r.ok),
    datasets: Object.fromEntries(
      [...results].map(([id, r]) => [
        id,
        r.ok
          ? {
              rowCount: r.frame.rowCount,
              truncated: r.truncated,
              fields: Object.fromEntries(r.frame.fields.map((f) => [f.name, f.type])),
            }
          : { errors: r.errors },
      ]),
    ),
    problems,
  };
}

const isNumber = (v: unknown) => typeof v === "number" && Number.isFinite(v);
/** A day that exists, with or without a time. */
const isDate = (v: unknown) => {
  const day = typeof v === "string" ? v.slice(0, 10) : "";
  const time = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00Z`) : Number.NaN;
  // 30 February may be read as 2 March.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(day);
};

/** Visuals that turn an aggregate into a size or a colour; a KPI or a matrix also shows text. */
const NUMBERS_ONLY = new Set(["gauge", "heatmap", "region-map", "radar-chart", "histogram"]);

/** Where the renderers read "10.5" as a number: pins, points, and values along a time axis. */
function readsNumericText(widget: Widget, channel: string, fields: Field[]): boolean {
  if (widget.type === "pin-map") return true;
  if (widget.type === "scatter-chart") return channel === "x" || channel === "y";
  if (channel !== "y" || !/^(line|area|bar)-chart$/.test(widget.type)) return false;
  const x = widget.encoding?.x;
  if (x?.type) return x.type === "temporal";
  // Bars over dates are categories unless the document says otherwise.
  const type = fields.find((f) => f.name === x?.field)?.type;
  return widget.type !== "bar-chart" && (type === "date" || type === "timestamp");
}

/**
 * Channels that only draw numbers or dates, on a field without a single one: valid to store, but
 * nothing shows. A few bad values are left to the widget, which draws the rest.
 */
function typeProblems(
  id: string,
  widget: Widget,
  def: WidgetDefinition | undefined,
  { fields, columns }: DataFrame,
): TaulerIssue[] {
  const aggregate = String(widget.options?.aggregate);
  // Counts work on any field, and so does one value of it where text can be shown.
  const anyField =
    /^count(Distinct)?$/.test(aggregate) ||
    (/^(first|last)$/.test(aggregate) && !NUMBERS_ONLY.has(widget.type));
  return Object.entries(widget.encoding ?? {}).flatMap(([channel, { field, aggregate: own }]) => {
    const accepts = def?.channels[channel]?.accepts ?? [];
    const numbers = accepts.includes("quantitative");
    const dates = accepts.includes("temporal");
    const type = fields.find((f) => f.name === field)?.type;
    if (!type || accepts.length === 0 || accepts.some((a) => a === "nominal" || a === "ordinal"))
      return [];
    // Ranges of a histogram are made of numbers whatever is counted in them.
    if (def?.channels[channel]?.aggregate && /^count/.test(own ?? "")) return [];
    if (numbers && anyField && !(widget.type === "histogram" && channel === "value")) return [];
    const values = (columns[field] ?? []).filter(
      (v) => v !== null && v !== undefined && !Number.isNaN(v),
    );
    // What still runs has no end.
    const mayBeEmpty =
      !def?.channels[channel]?.required || (widget.type === "timeline" && channel === "end");
    if (values.length === 0 && mayBeEmpty) return [];
    const readsText = readsNumericText(widget, channel, fields);
    const fits = (v: unknown) =>
      (numbers && isNumber(v)) ||
      (dates && isDate(v)) ||
      (readsText && typeof v === "string" && v.trim() !== "" && isNumber(Number(v)));
    if (values.some(fits)) return [];
    const types = [
      ...(numbers ? ["integer", "number"] : []),
      ...(dates ? ["date", "timestamp"] : []),
    ];
    const wanted = [...(numbers ? ["numbers"] : []), ...(dates ? ["dates"] : [])].join(" or ");
    const found =
      values.length === 0
        ? "is empty in every row"
        : types.includes(type)
          ? "has none that is valid"
          : `is ${type}`;
    return [
      issue(
        "FIELD_TYPE_MISMATCH",
        `Widget "${id}": ${channel} draws ${wanted}, but "${field}" ${found}.`,
        `${pointer("widgets", id, "encoding", channel)}/field`,
        { fieldsThatFit: fields.filter((f) => types.includes(f.type)).map((f) => f.name) },
        "warning",
      ),
    ];
  });
}

/** Columns a table is told to show that the dataset does not have: they show as dashes. */
function columnProblems(id: string, widget: Widget, names: string[]): TaulerIssue[] {
  const columns = widget.type === "table" ? widget.options?.columns : undefined;
  if (!Array.isArray(columns)) return [];
  return columns.flatMap((name, i) =>
    names.includes(String(name))
      ? []
      : [
          issue(
            "INVALID_FIELD_REFERENCE",
            `Field "${name}" does not exist.`,
            pointer("widgets", id, "options", "columns", String(i)),
            { availableFields: names },
          ),
        ],
  );
}
