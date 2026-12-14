import type { DashboardDocument, TaulerIssue } from "@tauler/core";
import type { DataFrame, DatasetProvider } from "@tauler/data";
import { useEffect, useMemo, useRef, useState } from "react";

export type DatasetState =
  | { status: "loading" }
  | { status: "ready"; frame: DataFrame; truncated: boolean }
  | { status: "error"; errors: TaulerIssue[] };

/** Inputs that change a dataset's result. Layout or title edits leave it alone, so nothing refetches. */
function datasetKey(doc: DashboardDocument, id: string): string {
  const dataset = doc.datasets[id];
  return JSON.stringify([dataset, dataset ? doc.sources[dataset.source] : undefined]);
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
): Record<string, DatasetState> {
  const [states, setStates] = useState<Record<string, DatasetState>>({});
  const running = useRef(new Map<string, { key: string; controller: AbortController }>());
  const providerRef = useRef(provider);
  const docRef = useRef(doc);
  docRef.current = doc;

  const signature = useMemo(() => {
    const ids = new Set<string>(scope === "all" ? Object.keys(doc.datasets) : []);
    for (const widget of Object.values(doc.widgets)) if (widget.dataset) ids.add(widget.dataset);
    return JSON.stringify([...ids].sort().map((id) => [id, datasetKey(doc, id)]));
  }, [doc, scope]);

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
        .runDataset(docRef.current, id, { signal: controller.signal })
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
              ? { status: "ready", frame: result.frame, truncated: result.truncated }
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
