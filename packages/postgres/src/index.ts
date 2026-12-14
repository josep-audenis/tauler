import type { DataFrame, Field, LogicalType } from "@tauler/data";
import { defineAdapter } from "@tauler/data";
import pg from "pg";
import { z } from "zod";

const ConfigSchema = z.strictObject({
  /** e.g. postgres://reader:…@db:5432/sales?sslmode=verify-full. Lives in host/gateway config only. */
  connectionString: z.string().min(1),
  maxConnections: z.int().min(1).max(100).default(5),
  /** Server-side cap per query, independent of the engine's timeout (which cancels from the client). */
  statementTimeoutMs: z.int().min(100).max(3_600_000).default(30_000),
});

const Value = z.union([z.string(), z.number(), z.boolean()]);
const Scalar = Value.nullable();

const QuerySchema = z.strictObject({
  /** One SELECT (or WITH … SELECT) statement. Parameters are $1, $2, …. */
  sql: z.string().trim().min(1).max(100_000),
  /** Scalars, or lists of scalars (sent as PostgreSQL arrays, e.g. for `= any($1)` filters). */
  params: z
    .array(z.union([Scalar, z.array(Value).max(10_000)]))
    .max(100)
    .default([]),
});

export type PostgresConfig = z.input<typeof ConfigSchema>;
export type PostgresQuery = z.input<typeof QuerySchema>;

interface Connection {
  pool: pg.Pool;
  statementTimeoutMs: number;
}

const OID_TYPES: Record<number, LogicalType> = {
  16: "boolean",
  20: "integer",
  21: "integer",
  23: "integer",
  26: "integer",
  700: "number",
  701: "number",
  1700: "number",
  1082: "date",
  1114: "timestamp",
  1184: "timestamp",
  114: "json",
  3802: "json",
};

/** "2026-01-02 03:04:05+00" → "2026-01-02T03:04:05+00:00": what the frame's timestamp type expects. */
const isoTimestamp = (text: string) => text.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");

/**
 * Values in their JSON form. shortcut: int8 and numeric become JS numbers (precision lost beyond
 * 2^53 / ~15 digits); return them as text if a source needs exact big values.
 */
const types = {
  getTypeParser(oid: number, format?: "text" | "binary") {
    if (oid === 20 || oid === 1700) return (text: string) => Number(text);
    if (oid === 1082) return (text: string) => text;
    if (oid === 1114 || oid === 1184) return isoTimestamp;
    return pg.types.getTypeParser(oid, format);
  },
} as pg.CustomTypesConfig;

/** Wrapped so the row limit is enforced by the database; the newline ends a trailing `--` comment. */
export function limitedSql(sql: string, paramCount: number): string {
  return `select * from (\n${sql.trim().replace(/;\s*$/, "")}\n) as tauler_query limit $${paramCount + 1}`;
}

function toFrame(result: pg.QueryArrayResult): DataFrame {
  const fields: Field[] = [];
  const columns: Record<string, unknown[]> = {};
  const taken = new Set<string>();
  result.fields.forEach((f, i) => {
    let name = f.name;
    for (let n = 2; taken.has(name); n++) name = `${f.name}_${n}`;
    taken.add(name);
    const values = result.rows.map((row) => row[i] ?? null);
    const hasObjects = values.some((v) => v !== null && typeof v === "object");
    fields.push({
      name,
      // Arrays, ranges and other composite values are returned as JSON.
      type: hasObjects ? "json" : (OID_TYPES[f.dataTypeID] ?? "string"),
      nullable: values.includes(null),
    });
    columns[name] = values;
  });
  return { fields, columns, rowCount: result.rows.length };
}

/**
 * Run inside a READ ONLY transaction that is always rolled back. Defence in depth: the gateway
 * should also connect as a role that can only SELECT.
 */
async function readOnly<T>(
  { pool, statementTimeoutMs }: Connection,
  signal: AbortSignal,
  body: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  const client = await pool.connect();
  // Cancel on the server: closing the socket alone would leave the query running.
  // processID is set from the server's BackendKeyData; @types/pg does not declare it.
  const pid = (client as pg.PoolClient & { processID?: number }).processID;
  const cancel = () => {
    pool.query("select pg_cancel_backend($1)", [pid]).catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    await client.query("begin transaction read only");
    await client.query(`set local statement_timeout = ${statementTimeoutMs}`);
    return await body(client);
  } catch (error) {
    throw signal.aborted ? signal.reason : error;
  } finally {
    signal.removeEventListener("abort", cancel);
    // A connection whose rollback fails is discarded instead of returned to the pool.
    const rollback = await client.query("rollback").then(
      () => undefined,
      (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
    );
    client.release(rollback);
  }
}

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;

function columnType(dataType: string): LogicalType {
  if (/^(smallint|integer|bigint)$/.test(dataType)) return "integer";
  if (/^(numeric|real|double precision)$/.test(dataType)) return "number";
  if (dataType === "boolean") return "boolean";
  if (dataType === "date") return "date";
  if (dataType.startsWith("timestamp")) return "timestamp";
  if (/^(json|jsonb|ARRAY)$/.test(dataType)) return "json";
  return "string";
}

const MAX_DISCOVERED_TABLES = 500;

/** PostgreSQL: native SQL, read-only, row-limited in the database, cancellable on the server. */
export const postgresAdapter = defineAdapter({
  id: "postgres",
  displayName: "PostgreSQL",
  capabilities: {
    schemaDiscovery: true,
    nativeQueries: true,
    filtering: true,
    aggregation: true,
    pagination: true,
    streaming: false,
  },
  configSchema: ConfigSchema,
  querySchema: QuerySchema,
  async connect(config: z.output<typeof ConfigSchema>) {
    const pool = new pg.Pool({
      connectionString: config.connectionString,
      max: config.maxConnections,
      idleTimeoutMillis: 30_000,
      application_name: "tauler",
    });
    // An idle client losing its connection must not crash the process.
    pool.on("error", () => {});
    try {
      await pool.query("select 1");
    } catch (error) {
      await pool.end();
      throw error;
    }
    return { pool, statementTimeoutMs: config.statementTimeoutMs } satisfies Connection;
  },
  async query(connection, { sql, params }: z.output<typeof QuerySchema>, { signal, maxRows }) {
    return readOnly(connection, signal, async (client) =>
      toFrame(
        await client.query({
          text: limitedSql(sql, params.length),
          values: [...params, maxRows],
          rowMode: "array",
          types,
        }),
      ),
    );
  },
  async discover(connection, { signal }) {
    const { rows } = await readOnly(connection, signal, (client) =>
      client.query<{ s: string; t: string; c: string; type: string; nullable: string }>(
        `select c.table_schema as s, c.table_name as t, c.column_name as c, c.data_type as type, c.is_nullable as nullable
           from information_schema.columns c
           join information_schema.tables t using (table_schema, table_name)
          where c.table_schema not in ('pg_catalog', 'information_schema')
            and c.table_schema not like 'pg\\_%'
          order by c.table_schema, c.table_name, c.ordinal_position`,
      ),
    );
    const tables = new Map<string, { schema: string; table: string; fields: Field[] }>();
    for (const row of rows) {
      const key = `${row.s}.${row.t}`;
      let entry = tables.get(key);
      if (!entry) {
        if (tables.size >= MAX_DISCOVERED_TABLES) break;
        entry = { schema: row.s, table: row.t, fields: [] };
        tables.set(key, entry);
      }
      entry.fields.push({
        name: row.c,
        type: columnType(row.type),
        nullable: row.nullable === "YES",
      });
    }
    return {
      collections: [...tables.values()].map(({ schema, table, fields }) => ({
        name: schema === "public" ? table : `${schema}.${table}`,
        query: { sql: `select * from ${ident(schema)}.${ident(table)}` },
        fields,
      })),
    };
  },
  async disconnect({ pool }) {
    await pool.end();
  },
});
