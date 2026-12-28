import { type Command, friendlyId } from "./commands.js";
import type { DashboardDocument, Transform, Variable } from "./schema.js";
import { variableRefs } from "./variables.js";

export interface CrossFilterOptions {
  /** Type of the clicked values. Default: string, or date for a channel with a `timeUnit`. */
  type?: Variable["type"];
  /**
   * Fields each dataset's result has, when known. Besides those with the same `origin`, fields of
   * the same name in datasets of the same source are then filtered too.
   */
  fields?: Readonly<Record<string, readonly string[]>>;
}

/**
 * Commands that make a click on a widget filter the datasets that have the clicked field: one or
 * two new variables, the click that sets them, and a filter in each dataset. A field is the same
 * when it has the same `origin` in `fieldInfo`, whatever a query calls it. Run them as one
 * transaction. Empty when the channel has no field or no dataset has it.
 */
export function crossFilterCommands(
  doc: DashboardDocument,
  widgetId: string,
  /** Encoding channel, or a column for a table. */
  channel: string,
  { type, fields = {} }: CrossFilterOptions = {},
): Command[] {
  const widget = doc.widgets[widgetId];
  const binding = widget?.type === "table" ? { field: channel } : widget?.encoding?.[channel];
  if (!widget?.dataset || !binding) return [];
  const clicked = widget.dataset;
  const isPeriod = "timeUnit" in binding && binding.timeUnit !== undefined;

  /** The source column a field is; without an origin, its own name in its source. */
  const origin = (dataset: string, field: string) =>
    doc.datasets[dataset]?.fieldInfo?.[field]?.origin ??
    JSON.stringify([doc.datasets[dataset]?.source, field]);
  const wanted = origin(clicked, binding.field);
  const matches = Object.entries(doc.datasets).flatMap(([id, dataset]) => {
    const names = [...Object.keys(dataset.fieldInfo ?? {}), ...(fields[id] ?? [])];
    const field = [...(id === clicked ? [binding.field] : []), ...names].find(
      (name) => origin(id, name) === wanted,
    );
    // Its own dataset only matters to the other widgets that show it.
    const isShared =
      id !== clicked ||
      Object.entries(doc.widgets).some(([w, other]) => w !== widgetId && other.dataset === id);
    return field !== undefined && isShared ? [{ id, dataset, field }] : [];
  });
  if (matches.length === 0) return [];

  const taken = new Set([...Object.keys(doc.variables ?? {}), ...variableRefs(doc.datasets)]);
  const start = friendlyId(isPeriod ? `${binding.field}_from` : binding.field, taken);
  const end = friendlyId(`${binding.field}_to`, [...taken, start]);

  const add = (id: string, variable: Variable): Command => ({
    type: "variable.add",
    payload: { id, ...variable },
  });
  const filter = (field: string): Transform =>
    isPeriod
      ? { type: "filter", field, operator: "between", value: [{ $var: start }, { $var: end }] }
      : { type: "filter", field, operator: "in", value: { $var: start } };
  return [
    ...(isPeriod
      ? [add(start, { type: "date" }), add(end, { type: "date" })]
      : [add(start, { type: type ?? "string", multiple: true })]),
    {
      type: "widget.update",
      payload: {
        id: widgetId,
        changes: {
          interactions: {
            click: { variable: start, channel, ...(isPeriod ? { endVariable: end } : {}) },
          },
        },
      },
    },
    ...matches.map(
      ({ id, dataset, field }): Command => ({
        type: "dataset.update",
        payload: { id, changes: { transforms: [...(dataset.transforms ?? []), filter(field)] } },
      }),
    ),
  ];
}
