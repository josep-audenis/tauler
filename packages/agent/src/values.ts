import {
  type Dashboard,
  issue,
  type TaulerIssue,
  type VariableValues,
  validateWidgetConfig,
  validateWidgetFields,
  widgetDataKey,
} from "@tauler/core";
import { BinWidthError, type DatasetProvider, type Row, visualValues } from "@tauler/data";
import { type PageOptions, readPage } from "./page.js";
import { MAX_PREVIEW_ROWS } from "./preview.js";

export interface WidgetValues {
  id: string;
  type: string;
  title?: string;
  /** The first rows it shows; see `visualValues`. Slicers and text have none. */
  rows?: Row[];
  /** How many rows there are. */
  rowCount?: number;
  /** The last totals it adds, the one of everything at the end. */
  totals?: Row[];
  /** How many totals there are. */
  totalsCount?: number;
  /** The dataset was cut at its row limit: the numbers are of a part of the data. */
  truncated?: boolean;
  /** Why it shows no data. */
  errors?: TaulerIssue[];
}

export interface DashboardValues {
  page?: string;
  /** What the slicers are set to. */
  variables: VariableValues;
  widgets: WidgetValues[];
}

/** The numbers each widget of a page shows, for an agent to read instead of a picture. */
export async function readDashboard(
  provider: DatasetProvider,
  dashboard: Dashboard,
  options: PageOptions & { limit?: number | undefined } = {},
): Promise<{ ok: true; value: DashboardValues } | { ok: false; errors: TaulerIssue[] }> {
  const { document, widgets: registry } = dashboard;
  const limit = Math.min(Math.max(1, options.limit ?? 20), MAX_PREVIEW_ROWS);
  const read = await readPage(provider, document, options);
  if (!read.ok) return read;
  const { page, variables, results } = read.value;

  const numbers = (id: string): Omit<WidgetValues, "id" | "type" | "title"> => {
    const widget = document.widgets[id];
    const def = widget && registry.get(widget.type);
    if (!widget || (def && !def.requiresDataset)) return {};
    const incomplete = validateWidgetConfig(id, widget, registry).filter((i) =>
      i.code.startsWith("MISSING_"),
    );
    const result = results.get(widgetDataKey(document, widget) ?? "")?.result;
    if (incomplete.length > 0 || !result) return { errors: incomplete };
    if (!result.ok) return { errors: result.errors };
    const { frame } = result;
    const errors = validateWidgetFields(
      id,
      widget,
      frame.fields.map((f) => f.name),
    );
    if (errors.length > 0) return { errors };
    try {
      const { rows, totals } = visualValues(widget, frame, def);
      return {
        rows: rows.slice(0, limit),
        rowCount: rows.length,
        ...(totals ? { totals: totals.slice(-limit), totalsCount: totals.length } : {}),
        ...(result.truncated ? { truncated: true } : {}),
      };
    } catch (error) {
      if (!(error instanceof BinWidthError)) throw error;
      return {
        errors: [issue("BIN_WIDTH_TOO_SMALL", error.message, `/widgets/${id}/options/width`)],
      };
    }
  };
  return {
    ok: true,
    value: {
      ...(page === undefined ? {} : { page }),
      variables,
      widgets: read.value.widgets.map((id) => {
        const { type = "", title } = document.widgets[id] ?? {};
        return { id, type, ...(title ? { title } : {}), ...numbers(id) };
      }),
    },
  };
}
