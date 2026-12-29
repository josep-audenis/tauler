import type { DashboardDocument, Widget } from "./schema.js";
import {
  datasetInputs,
  isUnset,
  pageOf,
  type VariableValues,
  variableDefault,
  variableRefs,
  variableValueProblem,
} from "./variables.js";

/** One run of a dataset that the widgets of a report need. */
export interface DatasetRun {
  /** What `widgetDataKey` gives for the widgets that show its result. */
  key: string;
  dataset: string;
  /** Variables to leave unset in this run, as null: merge them over the current values. */
  unset: VariableValues;
}

/** Variables a slicer sets that its own dataset filters by: it must keep offering every value. */
function ownFilters(doc: DashboardDocument, widget: Widget): string[] {
  if (widget.type !== "slicer" || !widget.dataset) return [];
  const own = [widget.options?.variable, widget.options?.endVariable];
  const { datasets, variables } = datasetInputs(doc, widget.dataset);
  // Without a value, a filter is left out; a query decides for itself what that means.
  const elsewhere = variableRefs(
    [widget.dataset, ...datasets].map((id) => [
      doc.datasets[id]?.query ?? null,
      (doc.datasets[id]?.transforms ?? []).filter((t) => t.type !== "filter"),
    ]),
  );
  return variables.filter((v) => own.includes(v) && !elsewhere.has(v));
}

/**
 * Which run a widget shows: its dataset's id, or for a slicer whose dataset its own variable
 * filters, a run of it without that filter. Undefined without a dataset.
 */
export function widgetDataKey(doc: DashboardDocument, widget: Widget): string | undefined {
  const without = ownFilters(doc, widget);
  return without.length > 0 ? JSON.stringify([widget.dataset, without]) : widget.dataset;
}

/**
 * The runs a report needs, each once however many widgets share it. `page` leaves out what only
 * other pages use; `all` adds the datasets no widget uses.
 */
export function datasetRuns(
  doc: DashboardDocument,
  options: { page?: string | undefined; all?: boolean } = {},
): DatasetRun[] {
  const runs = new Map<string, DatasetRun>(
    (options.all ? Object.keys(doc.datasets) : []).map((id) => [
      id,
      { key: id, dataset: id, unset: {} },
    ]),
  );
  for (const item of doc.layout.items) {
    const widget = doc.widgets[item.widgetId];
    const key = widget && widgetDataKey(doc, widget);
    if (
      widget?.dataset &&
      key &&
      (options.page === undefined || pageOf(doc, item) === options.page)
    )
      runs.set(key, {
        key,
        dataset: widget.dataset,
        unset: Object.fromEntries(ownFilters(doc, widget).map((v) => [v, null])),
      });
  }
  return [...runs.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/**
 * Current value of every variable: valid runtime values over document defaults. Unset
 * multi-value variables become [] so widgets can tell them apart. Invalid runtime values (from a
 * URL, say) are ignored rather than breaking the report.
 */
export function currentVariables(
  doc: DashboardDocument,
  runtime: VariableValues = {},
): VariableValues {
  const values: VariableValues = {};
  for (const [id, def] of Object.entries(doc.variables ?? {})) {
    const own = runtime[id];
    const value = own !== undefined && !variableValueProblem(def, own) ? own : variableDefault(def);
    values[id] = def.multiple && isUnset(value) ? [] : value;
  }
  return values;
}
