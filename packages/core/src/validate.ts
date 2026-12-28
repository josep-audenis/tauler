import { ExpressionError, parseExpression } from "./expression.js";
import { fromZodError, issue, pointer, type Result, type TaulerIssue } from "./issues.js";
import { migrate } from "./migrate.js";
import { type DashboardDocument, DashboardDocumentSchema } from "./schema.js";
import { pageOf, variableDefault, variableRefs, variableValueProblem } from "./variables.js";
import {
  builtinWidgets,
  optionsJsonSchema,
  validateWidgetConfig,
  type WidgetDefinition,
  type WidgetRegistry,
} from "./widgets.js";

const variableOptionCache = new WeakMap<WidgetDefinition, string[]>();
/** Option keys whose schema says they hold a variable id (`control: "variable"`, e.g. slicers). */
function variableOptions(def: WidgetDefinition): string[] {
  let keys = variableOptionCache.get(def);
  if (!keys) {
    const properties = (optionsJsonSchema(def).properties ?? {}) as Record<
      string,
      { control?: unknown }
    >;
    keys = Object.entries(properties)
      .filter(([, schema]) => schema.control === "variable")
      .map(([key]) => key);
    variableOptionCache.set(def, keys);
  }
  return keys;
}

/**
 * Integrity checks the schema alone cannot express: references between sections, layout
 * consistency and widget configuration. Returns errors and warnings; never throws.
 */
export function validateReferences(
  doc: DashboardDocument,
  registry: WidgetRegistry = builtinWidgets,
): TaulerIssue[] {
  const issues: TaulerIssue[] = [];
  const sourceIds = Object.keys(doc.sources);
  const datasetIds = Object.keys(doc.datasets);

  for (const [id, dataset] of Object.entries(doc.datasets)) {
    if (!(dataset.source in doc.sources)) {
      issues.push(
        issue(
          "UNKNOWN_SOURCE",
          `Dataset "${id}" references unknown source "${dataset.source}".`,
          `${pointer("datasets", id)}/source`,
          { availableSources: sourceIds },
        ),
      );
    }
  }

  const variableIds = Object.keys(doc.variables ?? {});
  const checkVariable = (variable: string, path: string, owner: string) => {
    if (!variableIds.includes(variable)) {
      issues.push(
        issue("UNKNOWN_VARIABLE", `${owner} references unknown variable "${variable}".`, path, {
          availableVariables: variableIds,
        }),
      );
    }
  };
  for (const [id, variable] of Object.entries(doc.variables ?? {})) {
    const problem = variableValueProblem(variable, variableDefault(variable));
    if (problem)
      issues.push(
        issue(
          "INVALID_VARIABLE_VALUE",
          `Default of variable "${id}": ${problem}.`,
          `${pointer("variables", id)}/default`,
        ),
      );
  }
  for (const [id, dataset] of Object.entries(doc.datasets)) {
    for (const variable of variableRefs([dataset.query ?? null, dataset.transforms ?? []]))
      checkVariable(variable, pointer("datasets", id), `Dataset "${id}"`);
    (dataset.transforms ?? []).forEach((t, index) => {
      const path = `${pointer("datasets", id)}/transforms/${index}`;
      if (t.type === "calculate") {
        try {
          parseExpression(t.expression);
        } catch (error) {
          if (!(error instanceof ExpressionError)) throw error;
          issues.push(
            issue("INVALID_EXPRESSION", `Dataset "${id}": ${error.message}`, `${path}/expression`, {
              position: error.position,
            }),
          );
        }
      } else if (t.type === "bin") {
        t.measures?.forEach(({ as }, i) => {
          if (as === `${t.field}_from` || as === `${t.field}_to`)
            issues.push(
              issue(
                "MEASURE_NAME_TAKEN",
                `Dataset "${id}": a measure cannot be called "${as}", the name of a limit of the ranges. Give it another name.`,
                `${path}/measures/${i}/as`,
              ),
            );
        });
      } else if (t.type === "join" && !(t.dataset in doc.datasets)) {
        issues.push(
          issue(
            "UNKNOWN_DATASET",
            `Dataset "${id}" joins unknown dataset "${t.dataset}".`,
            `${path}/dataset`,
            {
              availableDatasets: datasetIds,
            },
          ),
        );
      }
    });
    if (joinPath(doc, id, id)) {
      issues.push(
        issue(
          "JOIN_CYCLE",
          `Dataset "${id}" joins itself, directly or through other datasets.`,
          pointer("datasets", id),
        ),
      );
    }
  }

  for (const [id, widget] of Object.entries(doc.widgets)) {
    const click = widget.interactions?.click;
    if (click) {
      const path = `${pointer("widgets", id)}/interactions/click`;
      checkVariable(click.variable, `${path}/variable`, `Widget "${id}"`);
      if (click.endVariable)
        checkVariable(click.endVariable, `${path}/endVariable`, `Widget "${id}"`);
      if (widget.type !== "table" && !widget.encoding?.[click.channel]) {
        issues.push(
          issue(
            "UNBOUND_INTERACTION_CHANNEL",
            `Widget "${id}" sets "${click.variable}" from channel "${click.channel}", which has no field.`,
            `${path}/channel`,
            undefined,
            "warning",
          ),
        );
      }
    }
    const def = registry.get(widget.type);
    for (const key of def ? variableOptions(def) : []) {
      const value = widget.options?.[key];
      if (typeof value === "string")
        checkVariable(value, `${pointer("widgets", id)}/options/${key}`, `Widget "${id}"`);
    }
    if (widget.dataset !== undefined && !(widget.dataset in doc.datasets)) {
      issues.push(
        issue(
          "UNKNOWN_DATASET",
          `Widget "${id}" references unknown dataset "${widget.dataset}".`,
          `${pointer("widgets", id)}/dataset`,
          { availableDatasets: datasetIds },
        ),
      );
    }
    issues.push(...validateWidgetConfig(id, widget, registry));
  }

  const pageIds = (doc.pages ?? []).map((p) => p.id);
  pageIds.forEach((id, index) => {
    if (pageIds.indexOf(id) !== index)
      issues.push(
        issue(
          "DUPLICATE_PAGE",
          `Page "${id}" is defined more than once.`,
          pointer("pages", index, "id"),
        ),
      );
  });

  const { columns, items } = doc.layout;
  const placed = new Set<string>();
  items.forEach((item, index) => {
    const path = pointer("layout", "items", index);
    if (!(item.widgetId in doc.widgets)) {
      issues.push(
        issue(
          "UNKNOWN_WIDGET",
          `Layout item references unknown widget "${item.widgetId}".`,
          `${path}/widgetId`,
        ),
      );
    }
    if (placed.has(item.widgetId)) {
      issues.push(
        issue(
          "DUPLICATE_LAYOUT_ITEM",
          `Widget "${item.widgetId}" is placed more than once.`,
          `${path}/widgetId`,
        ),
      );
    }
    placed.add(item.widgetId);
    if (item.page !== undefined && !pageIds.includes(item.page)) {
      issues.push(
        issue(
          "UNKNOWN_PAGE",
          `Widget "${item.widgetId}" is on unknown page "${item.page}".`,
          `${path}/page`,
          {
            availablePages: pageIds,
          },
        ),
      );
    }
    if (item.x + item.w > columns) {
      issues.push(
        issue(
          "LAYOUT_OUT_OF_BOUNDS",
          `Widget "${item.widgetId}" spans columns ${item.x}–${item.x + item.w} but the grid has ${columns}.`,
          path,
          { columns },
        ),
      );
    }
    for (let j = 0; j < index; j++) {
      const other = items[j];
      // Widgets only collide with widgets on the same page.
      if (other && pageOf(doc, other) === pageOf(doc, item) && overlaps(item, other)) {
        issues.push(
          issue(
            "LAYOUT_OVERLAP",
            `Widget "${item.widgetId}" overlaps widget "${other.widgetId}".`,
            path,
            { overlapsWith: other.widgetId },
          ),
        );
      }
    }
  });
  for (const id of Object.keys(doc.widgets)) {
    if (!placed.has(id)) {
      issues.push(
        issue("MISSING_LAYOUT_ITEM", `Widget "${id}" has no layout item.`, pointer("widgets", id)),
      );
    }
  }
  return issues;
}

/** True when `from` reaches `target` through join transforms. */
function joinPath(
  doc: DashboardDocument,
  from: string,
  target: string,
  seen = new Set<string>(),
): boolean {
  for (const t of doc.datasets[from]?.transforms ?? []) {
    if (t.type !== "join") continue;
    if (t.dataset === target) return true;
    if (!seen.has(t.dataset)) {
      seen.add(t.dataset);
      if (joinPath(doc, t.dataset, target, seen)) return true;
    }
  }
  return false;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export interface ParseOptions {
  widgets?: WidgetRegistry;
}

/**
 * Parse untrusted input (a JSON string or value) into a valid dashboard document: migrate older
 * versions, apply defaults, check schema and references. The single entry point for imports.
 */
export function parseDashboard(
  input: unknown,
  options: ParseOptions = {},
): Result<DashboardDocument> {
  let raw = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch (e) {
      return {
        ok: false,
        errors: [issue("INVALID_JSON", `Not valid JSON: ${(e as Error).message}`, "")],
      };
    }
  }
  const migrated = migrate(raw);
  if (!migrated.ok) return migrated;
  const parsed = DashboardDocumentSchema.safeParse(migrated.value);
  if (!parsed.success) return { ok: false, errors: fromZodError(parsed.error) };
  return checkDocument(parsed.data, options.widgets);
}

/** Validate an already-typed document (schema + references). */
export function validateDashboard(doc: DashboardDocument, widgets?: WidgetRegistry): TaulerIssue[] {
  const parsed = DashboardDocumentSchema.safeParse(doc);
  if (!parsed.success) return fromZodError(parsed.error);
  return validateReferences(parsed.data, widgets);
}

export function checkDocument(
  doc: DashboardDocument,
  widgets?: WidgetRegistry,
): Result<DashboardDocument> {
  const issues = validateReferences(doc, widgets);
  const errors = issues.filter((i) => i.severity === "error");
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: doc, warnings: issues.filter((i) => i.severity === "warning") };
}
