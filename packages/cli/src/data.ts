import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { type DashboardDocument, issue, type TaulerIssue } from "@tauler/core";
import { createHttpProvider, type DatasetProvider } from "@tauler/data";
import { bearerAuth, createGateway, gatewayOptions, loadGatewayConfig } from "@tauler/gateway";

export interface DataAccess {
  provider: Required<DatasetProvider>;
  close(): Promise<void>;
}

export interface DataOptions {
  /** URL of a running gateway. */
  gateway?: string | undefined;
  /** Bearer token for that gateway. */
  token?: string | undefined;
  /** Gateway config file: the same gateway runs in this process. */
  config?: string | undefined;
}

/**
 * Data access always goes through a gateway, so the CLI and MCP server get the same guarantees
 * as browsers: documents only name configured connections, queries are read-only and limited,
 * and errors are scrubbed of credentials. With `config`, a private gateway listens on an
 * ephemeral loopback port behind a random token for the life of this process.
 */
export async function connectData(options: DataOptions): Promise<DataAccess | undefined> {
  if (options.gateway) {
    const headers: Record<string, string> = options.token
      ? { authorization: `Bearer ${options.token}` }
      : {};
    return {
      provider: createHttpProvider({ url: options.gateway, headers }),
      close: async () => {},
    };
  }
  if (!options.config) return undefined;
  const config = await loadGatewayConfig(options.config);
  const token = randomBytes(32).toString("hex");
  const app = await createGateway({ ...gatewayOptions(config), authorize: bearerAuth([token]) });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as AddressInfo;
  return {
    provider: createHttpProvider({
      url: `http://127.0.0.1:${port}`,
      headers: { authorization: `Bearer ${token}` },
    }),
    async close() {
      const closing = app.close();
      app.server.closeAllConnections();
      await closing;
    },
  };
}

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
