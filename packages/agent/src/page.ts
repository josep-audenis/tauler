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

export interface PageOptions {
  /** Default: the page of `widget`, else the first one. */
  page?: string | undefined;
  /** Only this widget. */
  widget?: string | undefined;
  variables?: Record<string, unknown> | undefined;
}

export interface PageData {
  page: string | undefined;
  /** The value of every variable. */
  variables: VariableValues;
  /** Ids of the widgets asked for. */
  widgets: string[];
  /** What they show, by `widgetDataKey`: every run they need, failed ones included. */
  results: Map<string, { dataset: string; variables: VariableValues; result: DatasetResult }>;
}

/** Find a page, or one widget of it, and run its datasets as a viewer would. */
export async function readPage(
  provider: DatasetProvider,
  document: DashboardDocument,
  options: PageOptions,
): Promise<{ ok: true; value: PageData } | { ok: false; errors: TaulerIssue[] }> {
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
      .map(async ({ key, dataset, unset }) => {
        const values = { ...variables, ...unset };
        const result = await runDataset(provider, document, dataset, { signal, variables: values });
        return [key, { dataset, variables: values, result }] as const;
      }),
  );
  return {
    ok: true,
    value: {
      page,
      variables,
      widgets: (shown ? [shown] : items).map((item) => item.widgetId),
      results: new Map(results),
    },
  };
}
