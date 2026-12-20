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
import type { DatasetProvider, Field } from "@tauler/data";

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
  const signal = AbortSignal.timeout(options.timeoutMs ?? 30_000);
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
      const { fields } = result.frame;
      problems.push(
        ...validateWidgetFields(
          id,
          widget,
          fields.map((f) => f.name),
        ),
        ...typeProblems(id, widget, dashboard.widgets.get(widget.type), fields),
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

/** Text in a channel that only draws numbers or only dates: valid to store, but nothing shows. */
function typeProblems(
  id: string,
  widget: Widget,
  def: WidgetDefinition | undefined,
  fields: Field[],
): TaulerIssue[] {
  // Counting works on any field.
  if (String(widget.options?.aggregate).startsWith("count")) return [];
  return Object.entries(widget.encoding ?? {}).flatMap(([channel, { field }]) => {
    const accepts = def?.channels[channel]?.accepts ?? [];
    const type = fields.find((f) => f.name === field)?.type;
    const [wanted, types] =
      accepts.join() === "quantitative"
        ? ["numbers", ["integer", "number"]]
        : accepts.join() === "temporal"
          ? ["dates", ["date", "timestamp"]]
          : ["", []];
    if (!wanted || !type || type === "null" || types.includes(type)) return [];
    return [
      issue(
        "FIELD_TYPE_MISMATCH",
        `Widget "${id}": ${channel} draws ${wanted}, but "${field}" is ${type}.`,
        `${pointer("widgets", id, "encoding", channel)}/field`,
        {
          fieldsThatFit: fields
            .filter((f) => (types as string[]).includes(f.type))
            .map((f) => f.name),
        },
        "warning",
      ),
    ];
  });
}
