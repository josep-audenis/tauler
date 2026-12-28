import {
  bindVariables,
  type DashboardDocument,
  type Dataset,
  ExpressionError,
  issue,
  isUnset,
  isVariableRef,
  MAX_BINS,
  pointer,
  resolveVariables,
  type TaulerIssue,
  type Transform,
  type VariableValues,
} from "@tauler/core";
import type { AnyAdapter, SourceDescription } from "./adapter.js";
import { type DataFrame, sliceFrame } from "./frame.js";
import { fromStandardIssues, issuePath, validateStandard } from "./standardSchema.js";
import { applyTransforms, BinWidthError, JoinTooLargeError, TransformError } from "./transforms.js";

export const DEFAULT_MAX_ROWS = 100_000;
export const DEFAULT_TIMEOUT_MS = 30_000;

export type DatasetResult =
  { ok: true; frame: DataFrame; truncated: boolean } | { ok: false; errors: TaulerIssue[] };

/**
 * What a viewer needs to get data. The data engine implements it; a host app can implement it
 * directly (its own backend, a gateway client) without adopting Tauler's adapter layer.
 */
export interface RunOptions {
  signal?: AbortSignal;
  /** Current values of report variables (slicers, clicks). Missing ones use their defaults. */
  variables?: Record<string, unknown>;
}

export interface DatasetProvider {
  runDataset(
    document: DashboardDocument,
    datasetId: string,
    options?: RunOptions,
  ): Promise<DatasetResult>;
  /** Optional: schema discovery for editors and agents (sources whose adapter supports it). */
  describeSource?(
    document: DashboardDocument,
    sourceId: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ ok: true; description: SourceDescription } | { ok: false; errors: TaulerIssue[] }>;
}

/** Resolves a source's `connectionRef` to adapter config. This is where hosts keep secrets. */
export type ConnectionResolver = (
  ref: string | undefined,
  sourceId: string,
) => unknown | Promise<unknown>;

export interface DataEngineOptions {
  adapters: Iterable<AnyAdapter>;
  connections?: ConnectionResolver;
  maxRows?: number;
  timeoutMs?: number;
}

export interface DataEngine extends DatasetProvider {
  readonly adapters: ReadonlyMap<string, AnyAdapter>;
  describeSource(
    document: DashboardDocument,
    sourceId: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ ok: true; description: SourceDescription } | { ok: false; errors: TaulerIssue[] }>;
  /** Disconnect every open connection. */
  dispose(): Promise<void>;
}

/**
 * Apply variable values to a dataset: `{ "$var" }` placeholders become JSON values, and filter
 * transforms whose variable is unset are dropped (a slicer showing "All").
 */
export function bindDataset(
  dataset: Dataset,
  values: VariableValues,
): { query: unknown; transforms: Transform[] } {
  const transforms = (dataset.transforms ?? []).flatMap((t) => {
    if (t.type === "filter" && isVariableRef(t.value) && isUnset(values[t.value.$var])) return [];
    const bound = bindVariables(t, values);
    // A range without limits filters nothing, not even the rows without a value.
    if (
      bound.type === "filter" &&
      bound.operator === "between" &&
      Array.isArray(bound.value) &&
      bound.value.every(isUnset)
    )
      return [];
    return [bound];
  });
  return { query: bindVariables(dataset.query ?? {}, values), transforms };
}

/** Settle with `promise`, or reject as soon as `signal` aborts, without cancelling the shared work. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

class DataIssue extends Error {
  constructor(readonly issues: TaulerIssue[]) {
    super(issues[0]?.message);
  }
}

export function createDataEngine(options: DataEngineOptions): DataEngine {
  const adapters = new Map<string, AnyAdapter>();
  for (const adapter of options.adapters) adapters.set(adapter.id, adapter);
  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const connections = new Map<string, { adapter: AnyAdapter; connection: Promise<unknown> }>();

  /**
   * Caller signal + timeout. A plain, cleared setTimeout rather than AbortSignal.timeout: Node
   * unrefs the latter's timer, so a hung query with nothing else pending would never time out.
   */
  function scope(parent?: AbortSignal) {
    const controller = new AbortController();
    const onAbort = () => controller.abort(parent?.reason);
    const timer = setTimeout(
      () => controller.abort(new DOMException(`Exceeded ${timeoutMs} ms`, "TimeoutError")),
      timeoutMs,
    );
    if (parent?.aborted) onAbort();
    else parent?.addEventListener("abort", onAbort, { once: true });
    return {
      signal: controller.signal,
      done() {
        clearTimeout(timer);
        parent?.removeEventListener("abort", onAbort);
      },
    };
  }

  async function connect(doc: DashboardDocument, sourceId: string, signal: AbortSignal) {
    const path = pointer("sources", sourceId);
    const source = doc.sources[sourceId];
    if (!source)
      throw new DataIssue([issue("UNKNOWN_SOURCE", `Source "${sourceId}" does not exist.`, path)]);
    const adapter = adapters.get(source.adapter);
    if (!adapter) {
      throw new DataIssue([
        issue(
          "UNKNOWN_ADAPTER",
          `No adapter "${source.adapter}" is registered.`,
          `${path}/adapter`,
          { availableAdapters: [...adapters.keys()] },
        ),
      ]);
    }
    // Cached per adapter + connection ref: datasets sharing a connection share one connect().
    const key = `${adapter.id}\u0000${source.connectionRef ?? ""}`;
    let entry = connections.get(key);
    if (!entry) {
      // A shared connection outlives the request that opened it: it gets its own timeout, not the
      // caller's signal, so one cancelled request cannot break the others waiting on it.
      const lifetime = scope();
      const connection = (async () => {
        const raw = await (options.connections?.(source.connectionRef, sourceId) ?? {});
        const config = await validateStandard(adapter.configSchema, raw);
        if (config.issues) {
          // Never echo config values: they may hold credentials.
          throw new DataIssue([
            issue(
              "INVALID_CONNECTION_CONFIG",
              `Connection "${source.connectionRef ?? sourceId}" is not valid for adapter "${adapter.id}".`,
              `${path}/connectionRef`,
              { problems: config.issues.map((i) => `${issuePath(i).join(".")}: ${i.message}`) },
            ),
          ]);
        }
        return adapter.connect(config.value, { signal: lifetime.signal });
      })().finally(lifetime.done);
      entry = { adapter, connection };
      connections.set(key, entry);
      connection.catch(() => connections.delete(key));
    }
    return { adapter, connection: await untilAborted(entry.connection, signal), path };
  }

  function toIssues(error: unknown, path: string, signal: AbortSignal): TaulerIssue[] {
    if (error instanceof DataIssue) return error.issues;
    if (signal.aborted) {
      const timedOut =
        signal.reason instanceof DOMException && signal.reason.name === "TimeoutError";
      return [
        timedOut
          ? issue("QUERY_TIMEOUT", `Query exceeded ${timeoutMs} ms.`, path)
          : issue("QUERY_CANCELLED", "Query was cancelled.", path),
      ];
    }
    if (error instanceof ExpressionError) {
      return [issue("INVALID_EXPRESSION", error.message, path, { position: error.position })];
    }
    if (error instanceof JoinTooLargeError) {
      return [
        issue("JOIN_TOO_LARGE", error.message, `${path}/transforms/${error.index}`, {
          maxRows: error.maxRows,
        }),
      ];
    }
    if (error instanceof BinWidthError) {
      return [
        issue("BIN_WIDTH_TOO_SMALL", error.message, `${path}/transforms/${error.index}`, {
          width: error.width,
          maxBins: MAX_BINS,
        }),
      ];
    }
    if (error instanceof TransformError) {
      return [
        issue("INVALID_FIELD_REFERENCE", error.message, `${path}/transforms/${error.index}`, {
          availableFields: error.availableFields,
        }),
      ];
    }
    return [issue("QUERY_FAILED", error instanceof Error ? error.message : String(error), path)];
  }

  /**
   * Run one dataset: bind variables, push what the adapter can into its query, run joined
   * datasets (same variables and signal), apply the remaining transforms. Throws DataIssue.
   */
  async function run(
    doc: DashboardDocument,
    datasetId: string,
    values: VariableValues,
    signal: AbortSignal,
    stack: readonly string[],
  ): Promise<{ frame: DataFrame; truncated: boolean }> {
    const path = pointer("datasets", datasetId);
    const dataset = doc.datasets[datasetId];
    if (!dataset)
      throw new DataIssue([
        issue("UNKNOWN_DATASET", `Dataset "${datasetId}" does not exist.`, path),
      ]);
    if (stack.includes(datasetId))
      throw new DataIssue([
        issue(
          "JOIN_CYCLE",
          `Dataset "${datasetId}" joins itself: ${[...stack, datasetId].join(" → ")}.`,
          path,
        ),
      ]);
    try {
      const bound = bindDataset(dataset, values);
      const { adapter, connection } = await connect(doc, dataset.source, signal);
      const query = await validateStandard(adapter.querySchema, bound.query);
      if (query.issues)
        throw new DataIssue(fromStandardIssues(query.issues, `${path}/query`, "INVALID_QUERY"));
      const pushed = adapter.pushDown?.(query.value, bound.transforms) ?? {
        query: query.value,
        consumed: 0,
      };
      const remaining = bound.transforms.slice(pushed.consumed);
      signal.throwIfAborted();
      // Ask for one row more than allowed so truncation is detectable.
      const [raw, joined] = await Promise.all([
        adapter.query(connection, pushed.query, {
          signal,
          maxRows: maxRows + 1,
        }) as Promise<DataFrame>,
        Promise.all(
          [...new Set(remaining.flatMap((t) => (t.type === "join" ? [t.dataset] : [])))].map(
            async (id) => [id, await run(doc, id, values, signal, [...stack, datasetId])] as const,
          ),
        ),
      ]);
      signal.throwIfAborted();
      const frame = applyTransforms(sliceFrame(raw, maxRows), remaining, {
        datasets: Object.fromEntries(joined.map(([id, r]) => [id, r.frame])),
        maxRows,
      });
      return { frame, truncated: raw.rowCount > maxRows || joined.some(([, r]) => r.truncated) };
    } catch (error) {
      // Report problems against the dataset they happened in (joined datasets included).
      throw new DataIssue(toIssues(error, path, signal));
    }
  }

  return {
    adapters,
    async runDataset(doc, datasetId, opts = {}) {
      const { signal, done } = scope(opts.signal);
      const path = pointer("datasets", datasetId);
      try {
        const values = resolveVariables(doc, opts.variables);
        if (!values.ok) return { ok: false, errors: values.errors };
        const { frame, truncated } = await run(doc, datasetId, values.value, signal, []);
        return {
          ok: true,
          frame: truncated
            ? { ...frame, metadata: { ...frame.metadata, truncated: true, maxRows } }
            : frame,
          truncated,
        };
      } catch (error) {
        return { ok: false, errors: toIssues(error, path, signal) };
      } finally {
        done();
      }
    },
    async describeSource(doc, sourceId, opts = {}) {
      const { signal, done } = scope(opts.signal);
      const path = pointer("sources", sourceId);
      try {
        const { adapter, connection } = await connect(doc, sourceId, signal);
        if (!adapter.discover) {
          return {
            ok: false,
            errors: [
              issue(
                "NOT_SUPPORTED",
                `Adapter "${adapter.id}" does not support schema discovery.`,
                path,
              ),
            ],
          };
        }
        return { ok: true, description: await adapter.discover(connection, { signal, maxRows }) };
      } catch (error) {
        return { ok: false, errors: toIssues(error, path, signal) };
      } finally {
        done();
      }
    },
    async dispose() {
      const open = [...connections.values()];
      connections.clear();
      await Promise.allSettled(
        open.map(async ({ adapter, connection }) => adapter.disconnect?.(await connection)),
      );
    },
  };
}
