import type { Transform } from "@tauler/core";
import type { DataFrame, Field } from "./frame.js";
import type { StandardSchema } from "./standardSchema.js";

/**
 * What an adapter can do. Editors and agents adapt to these instead of assuming every source is a
 * SQL database. Only `schemaDiscovery` and `nativeQueries` drive behaviour today; the rest are
 * informational; `pushDown` is what actually moves transforms to the source.
 */
export interface AdapterCapabilities {
  schemaDiscovery: boolean;
  nativeQueries: boolean;
  filtering: boolean;
  aggregation: boolean;
  pagination: boolean;
  streaming: boolean;
}

export interface QueryContext {
  /** Aborted on cancellation or timeout; adapters must pass it to I/O (fetch, drivers). */
  signal: AbortSignal;
  /** Adapters should not return more rows than this; the engine truncates anything beyond. */
  maxRows: number;
}

export interface DiscoveredCollection {
  name: string;
  /** Query that selects this collection whole, so agents can preview it without guessing syntax. */
  query: unknown;
  fields: Field[];
  rowCount?: number;
}

export interface SourceDescription {
  collections: DiscoveredCollection[];
}

/**
 * The data source protocol. `TConfig` comes from the host's connection resolver (never from the
 * dashboard document); `TQuery` is the dataset's `query`, validated by `querySchema` first.
 */
export interface DataSourceAdapter<TConfig = unknown, TQuery = unknown, TConnection = unknown> {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: AdapterCapabilities;
  /** Any Standard Schema validator (Zod, Valibot, ArkType, or written by hand). */
  readonly configSchema: StandardSchema<TConfig>;
  readonly querySchema: StandardSchema<TQuery>;
  /** JSON Schema of the query, for agents. Only needed when `querySchema` is not a Zod 4 schema. */
  readonly queryJsonSchema?: Record<string, unknown>;
  /** What the schema cannot say about writing a query, for agents: a few sentences. */
  readonly queryGuide?: string;
  connect(config: TConfig, context: { signal: AbortSignal }): Promise<TConnection>;
  discover?(connection: TConnection, context: QueryContext): Promise<SourceDescription>;
  query(connection: TConnection, query: TQuery, context: QueryContext): Promise<DataFrame>;
  /**
   * Fold the leading `transforms` into the native query so the database does the work (filters,
   * aggregation, sorting, limits). Returns the new query and how many transforms it absorbed; the
   * engine applies the rest in memory. Must be pure and produce the same rows the in-memory
   * transforms would (up to the database's collation and null ordering). Values must be passed
   * as parameters, never spliced into query text.
   */
  pushDown?(query: TQuery, transforms: readonly Transform[]): { query: TQuery; consumed: number };
  disconnect?(connection: TConnection): Promise<void>;
}

/** Erased adapter type for registries holding adapters with different generics. */
// biome-ignore lint/suspicious/noExplicitAny: registries hold heterogeneous adapters; each validates its own config and query.
export type AnyAdapter = DataSourceAdapter<any, any, any>;

/** What a schema's values are once validated. */
type Output<S> = S extends StandardSchema<infer T> ? T : never;

/**
 * Infers an adapter's types from its schemas, and keeps the schemas' own (such as Zod's `parse`).
 * The schemas are not intersected with `StandardSchema`: Zod 3 objects are not assignable to that.
 */
export function defineAdapter<CS extends StandardSchema, QS extends StandardSchema, TConnection>(
  adapter: Omit<
    DataSourceAdapter<Output<CS>, Output<QS>, TConnection>,
    "configSchema" | "querySchema"
  > & { configSchema: CS; querySchema: QS },
): DataSourceAdapter<Output<CS>, Output<QS>, TConnection> & { configSchema: CS; querySchema: QS };
/** The same with the types written out. */
export function defineAdapter<TConfig, TQuery, TConnection>(
  adapter: DataSourceAdapter<TConfig, TQuery, TConnection>,
): DataSourceAdapter<TConfig, TQuery, TConnection>;
export function defineAdapter(adapter: AnyAdapter): AnyAdapter {
  return adapter;
}
