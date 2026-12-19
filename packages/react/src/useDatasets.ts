import {
  type DashboardDocument,
  datasetInputs,
  pageOf,
  type TaulerIssue,
  type VariableValues,
} from "@tauler/core";
import type { DataFrame, DatasetProvider } from "@tauler/data";
import { useEffect, useMemo, useRef, useState } from "react";

export type DatasetState =
  | { status: "loading" }
  | { status: "ready"; frame: DataFrame; truncated: boolean }
  | { status: "error"; errors: TaulerIssue[] };

/** Inputs that change a dataset's result. Layout or title edits leave it alone, so nothing refetches. */
function datasetKey(doc: DashboardDocument, id: string, values: VariableValues): string {
  // This dataset and those it joins, with their sources, plus only the variables any of them use:
  // a slicer change reruns just the datasets it filters.
  const inputs = datasetInputs(doc, id);
  const definition = [id, ...inputs.datasets].map((d) => {
    const dataset = doc.datasets[d];
    return [dataset, dataset ? doc.sources[dataset.source] : undefined];
  });
  return JSON.stringify([definition, inputs.variables.map((v) => [v, values[v] ?? null])]);
}

export interface UseDatasetsOptions {
  /** Current variable values (already resolved against defaults). */
  variables?: VariableValues;
  /** Only run datasets used by widgets on this page ("used" scope). */
  page?: string | undefined;
}

/**
 * Run every dataset the document's widgets use, once each (widgets sharing a dataset share the
 * query). Reruns only datasets whose definition changed, aborts superseded runs, and ignores stale
 * responses, so a slow old result never overwrites a newer one.
 */
export function useDatasets(
  doc: DashboardDocument,
  provider: DatasetProvider,
  /** "used": datasets widgets reference (viewer). "all": every dataset (editor field lists, previews). */
  scope: "used" | "all" = "used",
  { variables = {}, page }: UseDatasetsOptions = {},
): Record<string, DatasetState> {
  const [states, setStates] = useState<Record<string, DatasetState>>({});
  const running = useRef(new Map<string, { key: string; controller: AbortController }>());
  const providerRef = useRef(provider);
  const docRef = useRef(doc);
  docRef.current = doc;
  const variablesRef = useRef(variables);
  variablesRef.current = variables;

  const signature = useMemo(() => {
    const ids = new Set<string>(scope === "all" ? Object.keys(doc.datasets) : []);
    for (const item of doc.layout.items) {
      const dataset = doc.widgets[item.widgetId]?.dataset;
      if (dataset && (page === undefined || pageOf(doc, item) === page)) ids.add(dataset);
    }
    return JSON.stringify([...ids].sort().map((id) => [id, datasetKey(doc, id, variables)]));
  }, [doc, scope, variables, page]);

  useEffect(() => {
    if (providerRef.current !== provider) {
      for (const run of running.current.values()) run.controller.abort();
      running.current.clear();
      providerRef.current = provider;
    }
    const wanted = new Map<string, string>(JSON.parse(signature));
    for (const [id, run] of running.current) {
      if (!wanted.has(id)) {
        run.controller.abort();
        running.current.delete(id);
        setStates(({ [id]: _removed, ...rest }) => rest);
      }
    }
    for (const [id, key] of wanted) {
      if (running.current.get(id)?.key === key) continue;
      running.current.get(id)?.controller.abort();
      const controller = new AbortController();
      running.current.set(id, { key, controller });
      setStates((s) => ({ ...s, [id]: { status: "loading" } }));
      provider
        .runDataset(docRef.current, id, {
          signal: controller.signal,
          variables: variablesRef.current,
        })
        .catch((e: unknown): { ok: false; errors: TaulerIssue[] } => ({
          ok: false,
          errors: [
            {
              code: "PROVIDER_ERROR",
              message: e instanceof Error ? e.message : String(e),
              path: `/datasets/${id}`,
              severity: "error",
            },
          ],
        }))
        .then((result) => {
          if (controller.signal.aborted) return;
          setStates((s) => ({
            ...s,
            [id]: result.ok
              ? {
                  status: "ready",
                  // Widgets get the frame alone, and not every provider marks it.
                  frame: result.truncated
                    ? { ...result.frame, metadata: { ...result.frame.metadata, truncated: true } }
                    : result.frame,
                  truncated: result.truncated,
                }
              : { status: "error", errors: result.errors },
          }));
        });
    }
  }, [signature, provider]);

  // Unmount (and StrictMode's simulated unmount): cancel everything and forget it, so a remount restarts.
  useEffect(() => {
    const runs = running.current;
    return () => {
      for (const run of runs.values()) run.controller.abort();
      runs.clear();
    };
  }, []);

  return states;
}
