import { createDashboard } from "@tauler/core";
import { describe, expect, it } from "vitest";
import { createDataEngine, memoryAdapter, restUrl } from "./index.js";

const rows = [
  { region: "north", year: 2025, revenue: 10 },
  { region: "south", year: 2025, revenue: 5 },
  { region: "north", year: 2026, revenue: 7 },
];

function setup() {
  const dash = createDashboard({ title: "t" });
  const r = dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "m" } },
    { type: "variable.add", payload: { id: "regions", type: "string", multiple: true } },
    { type: "variable.add", payload: { id: "table", type: "string", default: "sales" } },
    {
      type: "dataset.add",
      payload: {
        id: "sales",
        source: "mem",
        query: { table: { $var: "table" } },
        transforms: [
          { type: "filter", field: "region", operator: "in", value: { $var: "regions" } },
        ],
      },
    },
  ]);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  const engine = createDataEngine({
    adapters: [memoryAdapter],
    connections: () => ({ tables: { sales: rows, other: [{ region: "x" }] } }),
  });
  return { doc: dash.document, engine };
}

describe("variables in datasets", () => {
  it("drops filters whose variable is unset and applies them once set", async () => {
    const { doc, engine } = setup();
    const all = await engine.runDataset(doc, "sales");
    expect(all.ok && all.frame.rowCount).toBe(3);
    const north = await engine.runDataset(doc, "sales", { variables: { regions: ["north"] } });
    expect(north.ok && north.frame.columns.revenue).toEqual([10, 7]);
    const none = await engine.runDataset(doc, "sales", { variables: { regions: [] } });
    expect(none.ok && none.frame.rowCount).toBe(3);
  });

  it("binds query placeholders, defaults included", async () => {
    const { doc, engine } = setup();
    const other = await engine.runDataset(doc, "sales", { variables: { table: "other" } });
    expect(other.ok && other.frame.columns.region).toEqual(["x"]);
  });

  it("rejects values that do not match the variable", async () => {
    const { doc, engine } = setup();
    const bad = await engine.runDataset(doc, "sales", { variables: { regions: "north" } });
    expect(!bad.ok && bad.errors[0]).toMatchObject({
      code: "INVALID_VARIABLE_VALUE",
      path: "/variables/regions",
    });
  });

  it("leaves unset REST parameters out and joins lists", () => {
    expect(
      restUrl("https://api.example.com", "orders", { region: null, ids: [1, 2], q: "a" }).search,
    ).toBe("?ids=1%2C2&q=a");
  });
});
