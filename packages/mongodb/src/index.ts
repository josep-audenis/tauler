import type { Transform } from "@tauler/core";
import { betweenFilters, type DataFrame, defineAdapter, fromRows, type Row } from "@tauler/data";
import {
  Binary,
  Decimal128,
  type Document,
  Long,
  MongoClient,
  type MongoClientOptions,
  ObjectId,
} from "mongodb";
import { z } from "zod";

const ConfigSchema = z.strictObject({
  /** e.g. mongodb+srv://reader:…@cluster/?authSource=admin. Lives in host/gateway config only. */
  uri: z.string().min(1),
  database: z.string().min(1),
  maxPoolSize: z.int().min(1).max(100).default(5),
  /** Server-side cap per operation, independent of the engine's timeout. */
  maxTimeMs: z.int().min(100).max(3_600_000).default(30_000),
});

/**
 * Stages and operators a document may not use: writes ($out, $merge), server-side JavaScript
 * ($function, $accumulator, $where) and server introspection. Checked at any depth.
 */
export const FORBIDDEN_OPERATORS = new Set([
  "$out",
  "$merge",
  "$function",
  "$accumulator",
  "$where",
  "$currentOp",
  "$listSessions",
  "$listLocalSessions",
]);

/** JSON Pointer-ish path of the first forbidden operator inside `value`, if any. */
export function forbiddenOperator(value: unknown, path = ""): string | undefined {
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) {
      const found = forbiddenOperator(item, `${path}/${i}`);
      if (found) return found;
    }
  } else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      if (FORBIDDEN_OPERATORS.has(key)) return `${path}/${key}`;
      const found = forbiddenOperator(item, `${path}/${key}`);
      if (found) return found;
    }
  }
  return undefined;
}

const QuerySchema = z
  .strictObject({
    collection: z
      .string()
      .min(1)
      .max(255)
      .refine(
        (name) => !name.startsWith("system.") && !name.includes("$"),
        "Not a readable collection name.",
      ),
    /** Aggregation pipeline, as in `db.collection.aggregate(pipeline)`. */
    pipeline: z.array(z.record(z.string(), z.json())).max(100).default([]),
  })
  .superRefine((query, ctx) => {
    const found = forbiddenOperator(query.pipeline);
    if (found) {
      const operator = found.split("/").pop();
      ctx.addIssue({
        code: "custom",
        path: ["pipeline", ...found.split("/").slice(1)],
        message: `${operator} is not allowed: dashboards only read data.`,
      });
    }
  });

export type MongoConfig = z.input<typeof ConfigSchema>;
export type MongoQuery = z.input<typeof QuerySchema>;

interface Connection {
  client: MongoClient;
  database: string;
  maxTimeMs: number;
}

/** BSON values in their JSON form: ids as hex strings, dates as ISO strings, decimals as numbers. */
export function plain(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value !== "object") return value;
  if (value instanceof ObjectId) return value.toHexString();
  // shortcut: Decimal128 and Long become JS numbers (precision lost beyond ~15 digits / 2^53).
  if (value instanceof Decimal128) return Number(value.toString());
  if (value instanceof Long) return value.toNumber();
  if (value instanceof Binary) return value.toString("base64");
  if ("_bsontype" in value) return String(value);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
}

const toFrame = (docs: Document[]): DataFrame => fromRows(docs.map((doc) => plain(doc) as Row));

/** The driver aborts the operation on `signal`; results that raced the abort are dropped too. */
async function collect(
  cursor: { toArray(): Promise<Document[]> },
  signal: AbortSignal,
): Promise<Document[]> {
  signal.throwIfAborted();
  const docs = await cursor.toArray();
  signal.throwIfAborted();
  return docs;
}

const SAMPLE_SIZE = 100;
const MAX_DISCOVERED_COLLECTIONS = 200;

/** MongoDB: native aggregation pipelines, read-only by construction, row-limited on the server. */
type ParsedQuery = z.output<typeof QuerySchema>;
const isScalar = (v: unknown): v is string | number | boolean =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean";
/** Plain top-level field names only: "$…" would be an operator, "a.b" a path. */
const plainField = (name: string) =>
  !name.startsWith("$") && !name.includes(".") && !name.includes("\0");

type Comparison = "gt" | "gte" | "lt" | "lte";

/**
 * Comparisons as `$match` conditions. MongoDB never compares a date with text, and results show
 * dates as ISO text: a limit that is a day or a full ISO timestamp is compared with both.
 */
function comparisons(field: string, filters: { operator: Comparison; value: unknown }[]) {
  const text = Object.fromEntries(filters.map((f) => [`$${f.operator}`, f.value]));
  const dates = filters.map(({ operator, value }) => {
    const date = typeof value === "string" ? new Date(value) : undefined;
    if (!date || Number.isNaN(date.getTime())) return undefined;
    const iso = date.toISOString();
    if (iso === value) return [`$${operator}`, date] as const;
    if (iso.slice(0, 10) !== value) return undefined;
    // As text, midnight ("2026-01-02T00:00:00.000Z") comes after the day ("2026-01-02").
    return [operator.startsWith("g") ? "$gte" : "$lt", date] as const;
  });
  if (!dates.every((d) => d !== undefined)) return { [field]: text };
  return { $or: [{ [field]: text }, { [field]: Object.fromEntries(dates) }] };
}

/**
 * Append stages for leading filter / select / sort / limit transforms: filters → $match, select
 * → $project, one sort → $sort (nulls last, like the in-memory sort), limit → $limit. Stops at
 * anything else, at field names that are not plain top-level names, and at non-scalar values,
 * so a document can never inject operators through a transform.
 */
export function pushDownPipeline(
  query: ParsedQuery,
  transforms: readonly Transform[],
): { query: ParsedQuery; consumed: number } {
  const stages: Record<string, unknown>[] = [];
  let phase = 0; // 0 filters, 1 after select, 2 after sort, 3 after limit
  let consumed = 0;
  for (const t of transforms) {
    if (t.type === "filter" && phase === 0 && plainField(t.field)) {
      const v = t.value;
      const list = Array.isArray(v) && v.every((x) => x === null || isScalar(x)) ? v : undefined;
      const match =
        t.operator === "isNull" || (t.operator === "eq" && v === null)
          ? { [t.field]: null }
          : t.operator === "notNull" || (t.operator === "neq" && v === null)
            ? { [t.field]: { $ne: null } }
            : t.operator === "isEmpty"
              ? { [t.field]: { $in: [null, ""] } }
              : t.operator === "notEmpty"
                ? { [t.field]: { $nin: [null, ""] } }
                : t.operator === "in" && list
                  ? { [t.field]: { $in: list } }
                  : t.operator === "between" && list
                    ? comparisons(t.field, betweenFilters(list))
                    : (t.operator === "eq" || t.operator === "neq") && isScalar(v)
                      ? { [t.field]: { [t.operator === "eq" ? "$eq" : "$ne"]: v } }
                      : ["gt", "gte", "lt", "lte"].includes(t.operator) && isScalar(v)
                        ? comparisons(t.field, [{ operator: t.operator as Comparison, value: v }])
                        : undefined;
      if (!match) break;
      stages.push({ $match: match });
    } else if (t.type === "select" && phase === 0 && t.fields.every(plainField)) {
      stages.push({
        $project: {
          ...(t.fields.includes("_id") ? {} : { _id: 0 }),
          ...Object.fromEntries(t.fields.map((f) => [f, 1])),
        },
      });
      phase = 1;
    } else if (t.type === "sort" && phase <= 1 && t.by.every((b) => plainField(b.field))) {
      // MongoDB sorts null/missing first ascending; helper keys put them last (first when descending).
      const keys = t.by.map((b, i) => [`__tauler_null_${i}`, b] as const);
      stages.push(
        {
          $addFields: Object.fromEntries(
            keys.map(([k, b]) => [
              k,
              { $cond: [{ $eq: [{ $ifNull: [`$${b.field}`, null] }, null] }, 1, 0] },
            ]),
          ),
        },
        {
          $sort: Object.fromEntries(
            keys.flatMap(([k, b]) => {
              const dir = b.order === "desc" ? -1 : 1;
              return [
                [k, dir],
                [b.field, dir],
              ];
            }),
          ),
        },
        { $unset: keys.map(([k]) => k) },
      );
      phase = 2;
    } else if (t.type === "limit" && phase <= 2 && t.count > 0) {
      stages.push({ $limit: t.count });
      phase = 3;
    } else break;
    consumed++;
  }
  return consumed === 0
    ? { query, consumed }
    : {
        query: { ...query, pipeline: [...query.pipeline, ...stages] as ParsedQuery["pipeline"] },
        consumed,
      };
}

export const mongodbAdapter = defineAdapter({
  id: "mongodb",
  displayName: "MongoDB",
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
  pushDown: pushDownPipeline,
  async connect(config: z.output<typeof ConfigSchema>) {
    // Cast: the driver's options type extends Node's TLS options, which TypeScript 7 reads as required.
    const options = {
      maxPoolSize: config.maxPoolSize,
      appName: "tauler",
      serverSelectionTimeoutMS: 10_000,
    };
    const client = new MongoClient(config.uri, options as MongoClientOptions);
    try {
      await client.connect();
      await client.db(config.database).command({ ping: 1 });
    } catch (error) {
      await client.close();
      throw error;
    }
    return { client, database: config.database, maxTimeMs: config.maxTimeMs } satisfies Connection;
  },
  async query(
    connection,
    { collection, pipeline }: z.output<typeof QuerySchema>,
    { signal, maxRows },
  ) {
    const cursor = connection.client
      .db(connection.database)
      .collection(collection)
      .aggregate([...pipeline, { $limit: maxRows }], { maxTimeMS: connection.maxTimeMs, signal });
    return toFrame(await collect(cursor, signal));
  },
  async discover(connection, { signal }) {
    const db = connection.client.db(connection.database);
    const infos = await db
      .listCollections({ type: "collection" }, { nameOnly: true, signal })
      .toArray();
    const names = infos
      .map((info) => info.name)
      .filter((name) => !name.startsWith("system."))
      .sort()
      .slice(0, MAX_DISCOVERED_COLLECTIONS);
    const collections = [];
    for (const name of names) {
      signal.throwIfAborted();
      const sample = await collect(
        db
          .collection(name)
          .find({}, { limit: SAMPLE_SIZE, maxTimeMS: connection.maxTimeMs, signal }),
        signal,
      );
      collections.push({
        name,
        query: { collection: name },
        fields: toFrame(sample).fields,
        rowCount: await db
          .collection(name)
          .estimatedDocumentCount({ maxTimeMS: connection.maxTimeMs }),
      });
    }
    return { collections };
  },
  async disconnect({ client }) {
    await client.close();
  },
});
