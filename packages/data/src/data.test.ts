import { createDashboard, type DashboardDocument } from "@tauler/core";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type AnyAdapter,
  applyTransforms,
  createDataEngine,
  defineAdapter,
  fromRows,
  inferType,
  jsonAdapter,
  memoryAdapter,
  toRows,
} from "./index.js";

const sales = [
  { month: "2026-01-01", region: "north", revenue: 100 },
  { month: "2026-02-01", region: "north", revenue: 150.5 },
  { month: "2026-01-01", region: "south", revenue: 80 },
  { month: "2026-02-01", region: "south", revenue: null },
];

function doc(adapter: string, query: unknown, transforms: unknown[] = []): DashboardDocument {
  const dash = createDashboard();
  const res = dash.transaction([
    { type: "source.add", payload: { id: "src", adapter, connectionRef: "conn" } },
    { type: "dataset.add", payload: { id: "ds", source: "src", query, transforms } },
  ]);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  return res.document;
}

describe("DataFrame", () => {
  it("infers logical types and nullability", () => {
    const frame = fromRows(sales);
    expect(frame.fields).toEqual([
      { name: "month", type: "date", nullable: false },
      { name: "region", type: "string", nullable: false },
      { name: "revenue", type: "number", nullable: true },
    ]);
    expect(frame.rowCount).toBe(4);
    expect(toRows(frame)).toEqual(sales);
  });

  it("widens heterogeneous types", () => {
    expect(inferType([1, 2]).type).toBe("integer");
    expect(inferType(["2026-01-01", "2026-01-01T10:00:00Z"]).type).toBe("timestamp");
    expect(inferType(["a", 1]).type).toBe("json");
    expect(inferType([null, undefined])).toEqual({ type: "null", nullable: true });
  });
});

describe("transforms", () => {
  const frame = fromRows(sales);

  it("filter, sort, limit, select, rename", () => {
    const out = applyTransforms(frame, [
      { type: "filter", field: "revenue", operator: "notNull" },
      { type: "sort", by: [{ field: "revenue", order: "desc" }] },
      { type: "limit", count: 2 },
      { type: "select", fields: ["region", "revenue"] },
      { type: "rename", fields: { revenue: "amount" } },
    ]);
    expect(toRows(out)).toEqual([
      { region: "north", amount: 150.5 },
      { region: "north", amount: 100 },
    ]);
  });

  it("aggregates by group, skipping nulls", () => {
    const out = applyTransforms(frame, [
      {
        type: "aggregate",
        groupBy: ["region"],
        measures: [
          { field: "revenue", operation: "sum", as: "total" },
          { operation: "count", as: "rows" },
        ],
      },
    ]);
    expect(toRows(out)).toEqual([
      { region: "north", total: 250.5, rows: 2 },
      { region: "south", total: 80, rows: 2 },
    ]);
  });

  it("keeps field types when a filter empties the frame", () => {
    const out = applyTransforms(frame, [
      { type: "filter", field: "revenue", operator: "gt", value: 1e9 },
    ]);
    expect(out.rowCount).toBe(0);
    expect(out.fields.map((f) => f.type)).toEqual(["date", "string", "number"]);
  });
});

describe("data engine", () => {
  const engine = (connections: Record<string, unknown>, extra: AnyAdapter[] = []) =>
    createDataEngine({
      adapters: [memoryAdapter, jsonAdapter, ...extra],
      connections: (ref) => connections[ref ?? ""],
      maxRows: 3,
      timeoutMs: 200,
    });

  it("runs a JSON dataset end to end with transforms and truncation", async () => {
    const e = engine({ conn: { data: { payload: { rows: sales } } } });
    const res = await e.runDataset(
      doc("json", { path: "payload.rows" }, [{ type: "select", fields: ["month", "revenue"] }]),
      "ds",
    );
    expect(res.ok && res.truncated).toBe(true);
    expect(res.ok && res.frame.rowCount).toBe(3);
    expect(res.ok && res.frame.fields.map((f) => f.name)).toEqual(["month", "revenue"]);
  });

  it("runs memory datasets and discovers their schema", async () => {
    const e = engine({ conn: { tables: { sales } } });
    const d = doc("memory", { table: "sales" });
    const res = await e.runDataset(d, "ds");
    expect(res.ok && res.frame.columns.region).toEqual(["north", "north", "south"]);
    const described = await e.describeSource(d, "src");
    expect(described.ok && described.description.collections[0]).toMatchObject({
      name: "sales",
      query: { table: "sales" },
      rowCount: 4,
    });
  });

  it("returns structured errors instead of throwing", async () => {
    const e = engine({ conn: { tables: { sales } } });
    const badQuery = await e.runDataset(doc("memory", { tabel: "sales" }), "ds");
    expect(!badQuery.ok && badQuery.errors[0]?.code).toBe("INVALID_QUERY");
    const missingTable = await e.runDataset(doc("memory", { table: "nope" }), "ds");
    expect(!missingTable.ok && missingTable.errors[0]?.code).toBe("QUERY_FAILED");
    const badField = await e.runDataset(
      doc("memory", { table: "sales" }, [{ type: "select", fields: ["revnue"] }]),
      "ds",
    );
    expect(!badField.ok && badField.errors[0]).toMatchObject({
      code: "INVALID_FIELD_REFERENCE",
      path: "/datasets/ds/transforms/0",
    });
    const noAdapter = await e.runDataset(doc("postgres", {}), "ds");
    expect(!noAdapter.ok && noAdapter.errors[0]?.code).toBe("UNKNOWN_ADAPTER");
  });

  it("does not leak connection config in errors", async () => {
    const e = engine({ conn: { url: 42, password: "hunter2" } });
    const res = await e.runDataset(doc("json", {}), "ds");
    expect(!res.ok && res.errors[0]?.code).toBe("INVALID_CONNECTION_CONFIG");
    expect(JSON.stringify(res)).not.toContain("hunter2");
  });

  const hanging = defineAdapter({
    id: "slow",
    displayName: "Slow",
    capabilities: {
      schemaDiscovery: false,
      nativeQueries: false,
      filtering: false,
      aggregation: false,
      pagination: false,
      streaming: false,
    },
    configSchema: z.unknown(),
    querySchema: z.unknown(),
    connect: async () => ({}),
    query: (_c, _q, { signal }) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
      ),
  });

  it("times out and cancels", async () => {
    const e = engine({}, [hanging]);
    const timedOut = await e.runDataset(doc("slow", {}), "ds");
    expect(!timedOut.ok && timedOut.errors[0]?.code).toBe("QUERY_TIMEOUT");
    const controller = new AbortController();
    const pending = e.runDataset(doc("slow", {}), "ds", { signal: controller.signal });
    controller.abort();
    const cancelled = await pending;
    expect(!cancelled.ok && cancelled.errors[0]?.code).toBe("QUERY_CANCELLED");
  });

  it("a cancelled request does not break a connection other requests share", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const slowConnect = defineAdapter({
      ...memoryAdapter,
      id: "gated",
      connect: async (c, ctx) => {
        await gate;
        ctx.signal.throwIfAborted(); // like fetch: honours the signal it was given
        return memoryAdapter.connect(c, ctx);
      },
    });
    const e = engine({ conn: { tables: { sales } } }, [slowConnect]);
    const d = doc("gated", { table: "sales" });
    const controller = new AbortController();
    const first = e.runDataset(d, "ds", { signal: controller.signal });
    const second = e.runDataset(d, "ds");
    controller.abort();
    release();
    expect(((await first) as { errors: { code: string }[] }).errors[0]?.code).toBe(
      "QUERY_CANCELLED",
    );
    expect((await second).ok).toBe(true);
  });

  it("connects once per connection and disconnects on dispose", async () => {
    let connects = 0;
    let disconnects = 0;
    const counting = defineAdapter({
      ...memoryAdapter,
      id: "counting",
      connect: async (c, ctx) => {
        connects++;
        return memoryAdapter.connect(c, ctx);
      },
      disconnect: async () => void disconnects++,
    });
    const e = engine({ conn: { tables: { sales } } }, [counting]);
    const d = doc("counting", { table: "sales" });
    await Promise.all([e.runDataset(d, "ds"), e.runDataset(d, "ds")]);
    expect(connects).toBe(1);
    await e.dispose();
    expect(disconnects).toBe(1);
  });
});
