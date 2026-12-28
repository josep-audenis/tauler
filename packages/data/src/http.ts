import { type DashboardDocument, issue, type TaulerIssue } from "@tauler/core";
import type { SourceDescription } from "./adapter.js";
import type { DatasetProvider, DatasetResult, RunOptions } from "./engine.js";

export interface HttpProviderOptions {
  /** Gateway base URL, e.g. "https://data.example.com". */
  url: string;
  /** Extra headers per request (e.g. Authorization). A function is called for every request. */
  headers?:
    | Record<string, string>
    | (() => Record<string, string> | Promise<Record<string, string>>);
  fetch?: typeof fetch;
}

type Failure = { ok: false; errors: TaulerIssue[] };

export interface Connection {
  /** What a source's `connectionRef` says. */
  ref: string;
  adapter: string;
  /** JSON Schema of the adapter's `dataset.query`, when the host knows it. */
  querySchema?: unknown;
  /** What the schema cannot say about writing a query. */
  queryGuide?: string | undefined;
}

/** The named connections a host has, for sources to refer to. Never their config. */
export type ConnectionList = { ok: true; connections: Connection[] } | Failure;

export interface HttpProvider extends Required<DatasetProvider> {
  /** The gateway's connections. Using one may still be refused. */
  listConnections(options?: { signal?: AbortSignal }): Promise<ConnectionList>;
}

/**
 * A `DatasetProvider` that runs datasets on a Tauler gateway. The browser sends the document; the
 * gateway resolves connections and credentials, so they never reach the client.
 */
export function createHttpProvider(options: HttpProviderOptions): HttpProvider {
  const base = options.url.replace(/\/+$/, "");
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  /** POST `body` as JSON, or GET without one. */
  async function request<T>(
    path: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<T | Failure> {
    const headers =
      typeof options.headers === "function" ? await options.headers() : options.headers;
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, {
        ...(body === undefined
          ? { headers: { ...headers } }
          : {
              method: "POST",
              headers: { "content-type": "application/json", ...headers },
              body: JSON.stringify(body),
            }),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (signal?.aborted)
        return { ok: false, errors: [issue("QUERY_CANCELLED", "Query was cancelled.", "")] };
      return {
        ok: false,
        errors: [
          issue(
            "GATEWAY_UNAVAILABLE",
            `Gateway not reachable: ${error instanceof Error ? error.message : String(error)}`,
            "",
          ),
        ],
      };
    }
    const payload = (await response.json().catch(() => null)) as (T & { ok?: boolean }) | null;
    if (payload && typeof payload === "object" && "ok" in payload) return payload;
    return {
      ok: false,
      errors: [
        issue("GATEWAY_ERROR", `Gateway answered HTTP ${response.status} without a result.`, ""),
      ],
    };
  }

  return {
    runDataset(document: DashboardDocument, datasetId: string, opts: RunOptions = {}) {
      const body = opts.variables
        ? { document, datasetId, variables: opts.variables }
        : { document, datasetId };
      return request<DatasetResult>("/v1/datasets/run", body, opts.signal);
    },
    describeSource(document: DashboardDocument, sourceId: string, opts = {}) {
      return request<{ ok: true; description: SourceDescription }>(
        "/v1/sources/describe",
        { document, sourceId },
        opts.signal,
      );
    },
    async listConnections(opts = {}) {
      const result = await request<{
        ok: true;
        connections: Connection[];
        adapters: { id: string; querySchema?: unknown; queryGuide?: string }[];
      }>("/v1/capabilities", undefined, opts.signal);
      if (!result.ok) return result;
      const adapters = new Map(result.adapters.map((a) => [a.id, a]));
      return {
        ok: true,
        connections: result.connections.map(({ ref, adapter }) => ({
          ref,
          adapter,
          querySchema: adapters.get(adapter)?.querySchema,
          queryGuide: adapters.get(adapter)?.queryGuide,
        })),
      };
    },
  };
}
