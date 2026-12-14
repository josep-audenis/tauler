import { fromZodError, issue, pointer, type Result, type TaulerIssue } from "./issues.js";
import { migrate } from "./migrate.js";
import { type DashboardDocument, DashboardDocumentSchema } from "./schema.js";
import { builtinWidgets, validateWidgetConfig, type WidgetRegistry } from "./widgets.js";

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

  for (const [id, widget] of Object.entries(doc.widgets)) {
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
      if (other && overlaps(item, other)) {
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
