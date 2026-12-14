import { z } from "zod";
import { defineAdapter } from "../adapter.js";
import { type DataFrame, fromRows, type Row, sliceFrame } from "../frame.js";

export type MemoryTables = Record<string, readonly Row[] | DataFrame>;

const toFrame = (table: readonly Row[] | DataFrame): DataFrame =>
  Array.isArray(table) ? fromRows(table) : (table as DataFrame);

/**
 * In-memory tables supplied by the host application (embedded use, tests, generated data).
 * Config: `{ tables }` from the connection resolver. Query: `{ table: "name" }`.
 */
export const memoryAdapter = defineAdapter({
  id: "memory",
  displayName: "In-memory tables",
  capabilities: {
    schemaDiscovery: true,
    nativeQueries: false,
    filtering: false,
    aggregation: false,
    pagination: false,
    streaming: false,
  },
  configSchema: z.object({
    tables: z.record(
      z.string(),
      z.custom<readonly Row[] | DataFrame>((v) => typeof v === "object" && v !== null),
    ),
  }),
  querySchema: z.strictObject({ table: z.string().min(1) }),
  async connect(config: { tables: MemoryTables }) {
    return new Map(Object.entries(config.tables).map(([name, table]) => [name, toFrame(table)]));
  },
  async discover(tables) {
    return {
      collections: [...tables].map(([name, frame]) => ({
        name,
        query: { table: name },
        fields: frame.fields,
        rowCount: frame.rowCount,
      })),
    };
  },
  async query(tables, { table }, { maxRows }) {
    const frame = tables.get(table);
    if (!frame)
      throw new Error(
        `Table "${table}" does not exist. Available: ${[...tables.keys()].join(", ") || "none"}.`,
      );
    return sliceFrame(frame, maxRows);
  },
});
