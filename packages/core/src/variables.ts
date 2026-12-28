import { relativeRange } from "./dates.js";
import { issue, pointer, type Result, type TaulerIssue } from "./issues.js";
import {
  type DashboardDocument,
  type Dataset,
  type LayoutItem,
  RelativeDateSchema,
  type Variable,
} from "./schema.js";

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
/** Runtime variable values, by variable id. `null` (or `[]` for multiple) means "not set". */
export type VariableValues = Record<string, JsonValue>;

/** `{ "$var": "region" }`: a placeholder for a variable's value inside a query or filter. */
export function isVariableRef(value: unknown): value is { $var: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    typeof (value as { $var?: unknown }).$var === "string"
  );
}

/** Every variable id referenced anywhere inside `value`. */
export function variableRefs(value: unknown, found = new Set<string>()): Set<string> {
  if (isVariableRef(value)) found.add(value.$var);
  else if (Array.isArray(value)) for (const item of value) variableRefs(item, found);
  else if (typeof value === "object" && value !== null)
    for (const item of Object.values(value)) variableRefs(item, found);
  return found;
}

/** Variables a dataset depends on (query and transforms): what decides when it must rerun. */
export function datasetVariables(dataset: Dataset): string[] {
  return [...variableRefs([dataset.query ?? null, dataset.transforms ?? []])].sort();
}

/**
 * Everything a dataset's result depends on: the datasets it joins (transitively) and every
 * variable any of them uses. Cycles are reported by validation; here they just stop the walk.
 */
export function datasetInputs(
  doc: Pick<DashboardDocument, "datasets">,
  id: string,
): { datasets: string[]; variables: string[] } {
  const seen = new Set<string>([id]);
  const variables = new Set<string>();
  const visit = (current: string) => {
    const dataset = doc.datasets[current];
    if (!dataset) return;
    for (const v of datasetVariables(dataset)) variables.add(v);
    for (const t of dataset.transforms ?? []) {
      if (t.type === "join" && !seen.has(t.dataset)) {
        seen.add(t.dataset);
        visit(t.dataset);
      }
    }
  };
  visit(id);
  seen.delete(id);
  return { datasets: [...seen].sort(), variables: [...variables].sort() };
}

/**
 * Replace each `{ "$var": id }` with the variable's value (null when unset, [] included). Values are inserted
 * as JSON values only, never spliced into strings, so they cannot change a query's text.
 */
export function bindVariables<T>(value: T, values: VariableValues): T {
  if (isVariableRef(value)) {
    const bound = values[value.$var];
    return (isUnset(bound) ? null : bound) as T;
  }
  if (Array.isArray(value)) return value.map((item) => bindVariables(item, values)) as T;
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, bindVariables(v, values)]),
    ) as T;
  return value;
}

/** True for values that mean "no selection": filters bound to them are skipped. */
export const isUnset = (value: unknown) =>
  value === null || value === undefined || (Array.isArray(value) && value.length === 0);

const DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function scalarProblem(type: Variable["type"], value: unknown): string | undefined {
  switch (type) {
    case "string":
      return typeof value === "string" && value.length <= 10_000 ? undefined : "expected a string";
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? undefined : "expected a number";
    case "boolean":
      return typeof value === "boolean" ? undefined : "expected true or false";
    case "date":
      return typeof value === "string" && DATE.test(value) ? undefined : "expected an ISO date";
  }
}

/** Why `value` does not fit the variable definition, or undefined when it does. */
export function variableValueProblem(variable: Variable, value: unknown): string | undefined {
  if (isUnset(value)) return undefined;
  if (variable.multiple) {
    if (!Array.isArray(value)) return "expected a list of values";
    if (value.length > 1000) return "too many values (max 1000)";
    for (const item of value) {
      // An item can be "no value", so that a list filter also keeps the rows without one.
      if (item === null) continue;
      const problem = scalarProblem(variable.type, item);
      if (problem) return problem;
    }
    return undefined;
  }
  return Array.isArray(value) ? "expected a single value" : scalarProblem(variable.type, value);
}

/** A variable's default value today, or null when it has none: relative dates become real ones. */
export function variableDefault(variable: Variable, today?: Date): JsonValue {
  const relative = RelativeDateSchema.safeParse(variable.default);
  if (variable.type !== "date" || variable.multiple || !relative.success)
    return (variable.default ?? null) as JsonValue;
  return relativeRange(relative.data.$period, today)[relative.data.bound === "start" ? 0 : 1];
}

/**
 * Current values of every variable: runtime values over document defaults. Runtime values come
 * from users (slicers, URLs, API callers), so each is checked against its definition.
 */
export function resolveVariables(
  doc: DashboardDocument,
  runtime: Record<string, unknown> = {},
): Result<VariableValues> {
  const defs = doc.variables ?? {};
  const errors: TaulerIssue[] = [];
  const values: VariableValues = {};
  for (const [id, variable] of Object.entries(defs)) values[id] = variableDefault(variable);
  for (const [id, value] of Object.entries(runtime)) {
    const variable = defs[id];
    if (!variable) {
      errors.push(
        issue("UNKNOWN_VARIABLE", `Variable "${id}" is not defined.`, pointer("variables", id), {
          availableVariables: Object.keys(defs),
        }),
      );
      continue;
    }
    const problem = variableValueProblem(variable, value);
    if (problem)
      errors.push(
        issue("INVALID_VARIABLE_VALUE", `Variable "${id}": ${problem}.`, pointer("variables", id)),
      );
    else values[id] = (value ?? null) as JsonValue;
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: values, warnings: [] };
}

/** Page a layout item is on: its own, else the first page; undefined when the report has none. */
export function pageOf(
  doc: Pick<DashboardDocument, "pages">,
  item: Pick<LayoutItem, "page">,
): string | undefined {
  return item.page ?? doc.pages?.[0]?.id;
}
