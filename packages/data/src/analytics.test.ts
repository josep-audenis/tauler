import { createDashboard, type Transform } from "@tauler/core";
import { describe, expect, it } from "vitest";
import { createDataEngine, memoryAdapter } from "./index.js";

const orders = [
  { id: 1, customer: "c1", revenue: 100, cost: 60 },
  { id: 2, customer: "c2", revenue: 50, cost: 50 },
  { id: 3, customer: "c9", revenue: 10, cost: null },
];
const customers = [
  { customer: "c1", country: "ES", revenue: "not orders" },
  { customer: "c2", country: "FR" },
];

function setup(maxRows?: number) {
  const dash = createDashboard({ title: "t" });
  const res = dash.transaction([
    { type: "source.add", payload: { id: "db", adapter: "memory", connectionRef: "db" } },
    { type: "source.add", payload: { id: "crm", adapter: "memory", connectionRef: "crm" } },
    { type: "variable.add", payload: { id: "country", type: "string" } },
    {
      type: "dataset.add",
      payload: {
        id: "customers",
        source: "crm",
        query: { table: "customers" },
        transforms: [
          { type: "filter", field: "country", operator: "eq", value: { $var: "country" } },
        ],
      },
    },
    {
      type: "dataset.add",
      payload: {
        id: "orders",
        source: "db",
        query: { table: "orders" },
        transforms: [
          {
            type: "calculate",
            as: "margin",
            expression: "if(revenue > 0, round((revenue - cost) / revenue, 2), null)",
          },
          {
            type: "join",
            dataset: "customers",
            on: [{ left: "customer", right: "customer" }],
            how: "left",
          },
        ],
      },
    },
  ]);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  const engine = createDataEngine({
    adapters: [memoryAdapter],
    connections: (ref) => ({ tables: ref === "crm" ? { customers } : { orders } }),
    ...(maxRows ? { maxRows } : {}),
  });
  return { dash, engine };
}

describe("calculate and join", () => {
  it("computes fields and joins datasets from different sources", async () => {
    const { dash, engine } = setup();
    const r = await engine.runDataset(dash.document, "orders");
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.frame.columns.margin).toEqual([0.4, 0, null]);
    expect(r.frame.columns.country).toEqual(["ES", "FR", null]);
    // Colliding names get the other dataset's id as a suffix.
    expect(r.frame.columns.revenue_customers).toEqual(["not orders", null, null]);
    expect(r.frame.fields.find((f) => f.name === "margin")?.type).toBe("number");
  });

  it("passes variables to joined datasets; inner joins drop unmatched rows", async () => {
    const { dash, engine } = setup();
    dash.execute({
      type: "dataset.update",
      payload: {
        id: "orders",
        changes: {
          transforms: [
            { type: "join", dataset: "customers", on: [{ left: "customer", right: "customer" }] },
          ],
        },
      },
    });
    const r = await engine.runDataset(dash.document, "orders", { variables: { country: "FR" } });
    expect(r.ok && r.frame.columns.id).toEqual([2]);
  });

  it("reports bad join fields, oversized joins and expression errors structurally", async () => {
    // 3 × 3 rows on one key: 9 joined rows, above the cap of 5.
    const dupes = Array.from({ length: 3 }, () => ({
      customer: "c1",
      country: "ES",
      revenue: 1,
      cost: 0,
    }));
    const { dash } = setup();
    const small = createDataEngine({
      adapters: [memoryAdapter],
      connections: (ref) => ({ tables: ref === "crm" ? { customers: dupes } : { orders: dupes } }),
      maxRows: 5,
    });
    const big = await small.runDataset(dash.document, "orders");
    expect(!big.ok && big.errors[0]).toMatchObject({
      code: "JOIN_TOO_LARGE",
      path: "/datasets/orders/transforms/1",
    });

    const { dash: d2, engine: e2 } = setup();
    d2.execute({
      type: "dataset.update",
      payload: {
        id: "orders",
        changes: {
          transforms: [
            { type: "join", dataset: "customers", on: [{ left: "customer", right: "nope" }] },
          ],
        },
      },
    });
    const bad = await e2.runDataset(d2.document, "orders");
    expect(!bad.ok && bad.errors[0]).toMatchObject({
      code: "INVALID_FIELD_REFERENCE",
      details: { availableFields: ["customer", "country", "revenue"] },
    });

    d2.execute({
      type: "dataset.update",
      payload: {
        id: "orders",
        changes: { transforms: [{ type: "calculate", as: "x", expression: "nope * 2" }] },
      },
    });
    const missing = await e2.runDataset(d2.document, "orders");
    expect(!missing.ok && missing.errors[0]?.code).toBe("INVALID_FIELD_REFERENCE");
  });

  it("refuses removing a dataset another one joins", () => {
    const { dash } = setup();
    const r = dash.execute({ type: "dataset.remove", payload: { id: "customers" } });
    expect(!r.ok && r.errors[0]).toMatchObject({
      code: "REFERENCE_IN_USE",
      details: { referencedBy: [], joinedBy: ["orders"] },
    });
  });
});

describe("push-down", () => {
  it("runs absorbed transforms in the adapter and the rest in memory", async () => {
    const seen: unknown[] = [];
    const adapter = {
      ...memoryAdapter,
      id: "pushy",
      pushDown(query: { table: string }, transforms: readonly Transform[]) {
        const consumed = transforms[0]?.type === "limit" ? 1 : 0;
        return { query: { ...query, limit: consumed ? 1 : undefined }, consumed };
      },
      async query(connection: never, query: { table: string; limit?: number }, ctx: never) {
        seen.push(query);
        const frame = await memoryAdapter.query(connection, { table: query.table }, ctx);
        return query.limit
          ? {
              ...frame,
              rowCount: 1,
              columns: Object.fromEntries(
                Object.entries(frame.columns).map(([k, v]) => [k, v.slice(0, 1)]),
              ),
            }
          : frame;
      },
    } as unknown as typeof memoryAdapter;
    const dash = createDashboard({ title: "t" });
    dash.transaction([
      { type: "source.add", payload: { id: "s", adapter: "pushy" } },
      {
        type: "dataset.add",
        payload: {
          id: "d",
          source: "s",
          query: { table: "orders" },
          transforms: [
            { type: "limit", count: 1 },
            { type: "calculate", as: "x", expression: "id * 10" },
          ],
        },
      },
    ]);
    const engine = createDataEngine({
      adapters: [adapter],
      connections: () => ({ tables: { orders } }),
    });
    const r = await engine.runDataset(dash.document, "d");
    expect(seen).toEqual([{ table: "orders", limit: 1 }]);
    expect(r.ok && r.frame.columns.x).toEqual([10]);
  });
});
