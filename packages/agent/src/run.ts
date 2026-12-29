import { type DashboardDocument, issue } from "@tauler/core";
import type { DatasetProvider, DatasetResult, RunOptions } from "@tauler/data";

/** Run a dataset; a provider that throws gives a failed result, as in the viewer. */
export const runDataset = (
  provider: DatasetProvider,
  doc: DashboardDocument,
  id: string,
  options: RunOptions,
): Promise<DatasetResult> =>
  provider.runDataset(doc, id, options).catch((e: unknown) => ({
    ok: false,
    errors: [issue("PROVIDER_ERROR", e instanceof Error ? e.message : String(e), "")],
  }));
