import {
  currentVariables,
  type DashboardDocument,
  datasetRuns,
  issue,
  pageOf,
  resolveVariables,
  type TaulerIssue,
  type VariableValues,
  widgetDataKey,
} from "@tauler/core";
import type { DatasetProvider, DatasetResult } from "@tauler/data";
import { runDataset } from "./run.js";

/** What to draw, with its data: whoever draws it needs no access to a source. */
export interface PictureRequest {
  document: DashboardDocument;
  /** Page to draw. Left out when the report has none. */
  page?: string;
  /** Only this widget of the page, at the size it has there. */
  widget?: string;
  /** Overrides the document's theme mode. */
  theme?: "light" | "dark";
  /** The value of every variable. */
  variables: VariableValues;
  /** The dataset runs the page needs (see `datasetRuns`), failed ones included. */
  results: {
    dataset: string;
    /** The values it ran with. */
    variables: VariableValues;
    result: DatasetResult;
  }[];
}

export interface Picture {
  /** The image, in base64. */
  data: string;
  mimeType: string;
  width: number;
  height: number;
  /** The page went on below the picture. */
  cut?: boolean;
}

/** Read the data a picture needs, as a viewer would, and have it drawn. */
export async function viewDashboard(
  provider: DatasetProvider,
  draw: (request: PictureRequest) => Promise<Picture>,
  document: DashboardDocument,
  options: {
    page?: string | undefined;
    widget?: string | undefined;
    theme?: "light" | "dark" | undefined;
    variables?: Record<string, unknown> | undefined;
  } = {},
): Promise<{ ok: true; picture: Picture } | { ok: false; errors: TaulerIssue[] }> {
  const fail = (...errors: TaulerIssue[]) => ({ ok: false as const, errors });
  const resolved = resolveVariables(document, options.variables);
  if (!resolved.ok) return resolved;
  const variables = currentVariables(document, resolved.value);

  const shown = document.layout.items.find((item) => item.widgetId === options.widget);
  const widget = shown && document.widgets[shown.widgetId];
  if (options.widget !== undefined && !widget)
    return fail(
      issue("UNKNOWN_WIDGET", `There is no widget "${options.widget}".`, "/widget", {
        availableWidgets: document.layout.items.map((item) => item.widgetId),
      }),
    );
  const pages = document.pages?.map((p) => p.id);
  const page = options.page ?? (shown ? pageOf(document, shown) : pages?.[0]);
  if (page !== undefined && !pages?.includes(page))
    return fail(
      issue("UNKNOWN_PAGE", `There is no page "${page}".`, "/page", {
        availablePages: pages ?? [],
      }),
    );
  const items = document.layout.items.filter((item) => pageOf(document, item) === page);
  if (shown && !items.includes(shown))
    return fail(
      issue(
        "UNKNOWN_WIDGET",
        `Widget "${options.widget}" is on page "${pageOf(document, shown)}", not on "${page}".`,
        "/widget",
      ),
    );
  if (items.length === 0)
    return fail(issue("NOT_FOUND", "The page has no widgets to show.", "/page"));

  const only = widget && widgetDataKey(document, widget);
  const signal = AbortSignal.timeout(30_000);
  const results = await Promise.all(
    datasetRuns(document, { page })
      .filter((run) => !widget || run.key === only)
      .map(async ({ dataset, unset }) => {
        const values = { ...variables, ...unset };
        const result = await runDataset(provider, document, dataset, { signal, variables: values });
        return { dataset, variables: values, result };
      }),
  );
  try {
    const picture = await draw({
      document,
      variables,
      results,
      ...(page === undefined ? {} : { page }),
      ...(options.widget === undefined ? {} : { widget: options.widget }),
      ...(options.theme ? { theme: options.theme } : {}),
    });
    return { ok: true, picture };
  } catch (error) {
    return fail(
      issue("PICTURE_FAILED", error instanceof Error ? error.message : String(error), ""),
    );
  }
}
