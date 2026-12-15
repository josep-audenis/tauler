import { type DashboardDocument, issue, type TaulerIssue } from "@tauler/core";
import type { DatasetProvider } from "@tauler/data";

export const MAX_PREVIEW_ROWS = 1000;

export interface PreviewOptions {
  variables?: Record<string, unknown>;
  /** Rows returned (default 50, at most 1000). The gateway's own row limit still applies. */
  limit?: number;
  timeoutMs?: number;
}

export type Preview =
  | {
      ok: true;
      fields: { name: string; type: string }[];
      rows: Record<string, unknown>[];
      rowCount: number;
      /** The gateway hit its row limit: rowCount is not the full result. */
      truncated: boolean;
    }
  | { ok: false; errors: TaulerIssue[] };

/** Run one dataset and return its first rows as objects. */
export async function previewDataset(
  provider: DatasetProvider,
  doc: DashboardDocument,
  datasetId: string,
  options: PreviewOptions = {},
): Promise<Preview> {
  const limit = Math.min(Math.max(1, options.limit ?? 50), MAX_PREVIEW_ROWS);
  const signal = AbortSignal.timeout(options.timeoutMs ?? 30_000);
  const result = await provider
    .runDataset(doc, datasetId, {
      signal,
      ...(options.variables ? { variables: options.variables } : {}),
    })
    .catch((e: unknown) => ({
      ok: false as const,
      errors: [issue("PROVIDER_ERROR", e instanceof Error ? e.message : String(e), "")],
    }));
  if (!result.ok) return result;
  const { frame } = result;
  const rows = Array.from({ length: Math.min(limit, frame.rowCount) }, (_, i) =>
    Object.fromEntries(frame.fields.map((f) => [f.name, frame.columns[f.name]?.[i] ?? null])),
  );
  return {
    ok: true,
    fields: frame.fields.map((f) => ({ name: f.name, type: f.type })),
    rows,
    rowCount: frame.rowCount,
    truncated: result.truncated,
  };
}
