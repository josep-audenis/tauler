import { type ComparisonOperator, createDashboard, type JsonValue } from "@tauler/core";
import { describe, expect, it } from "vitest";
import { applyTransforms, createDataEngine, memoryAdapter, restUrl } from "./index.js";

const rows = [
  { region: "north", year: 2025, revenue: 10, maybe: 1 },
  { region: "south", year: 2025, revenue: 5, maybe: 2 },
  { region: "north", year: 2026, revenue: 7, maybe: null },
];

const mixed = [null, undefined, "", "a", "b", "2026-01-31T22:00:00Z"];
function filterRows(operator: ComparisonOperator, value?: JsonValue) {
  const frame = {
    fields: [{ name: "v", type: "string" as const, nullable: true }],
    columns: { v: mixed },
    rowCount: mixed.length,
  };
  return applyTransforms(frame, [{ type: "filter", field: "v", operator, value }]).columns.v;
}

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

  it("filters by a range of variables, whose unset limits are open", async () => {
    const { doc, engine } = setup();
    const dash = createDashboard();
    dash.replace(doc);
    dash.transaction([
      { type: "variable.add", payload: { id: "from", type: "number" } },
      { type: "variable.add", payload: { id: "to", type: "number" } },
      {
        type: "dataset.update",
        payload: {
          id: "sales",
          changes: {
            transforms: [
              {
                type: "filter",
                field: "maybe",
                operator: "between",
                value: [{ $var: "from" }, { $var: "to" }],
              },
            ],
          },
        },
      },
    ]);
    const ids = async (variables: Record<string, number>) => {
      const r = await engine.runDataset(dash.document, "sales", { variables });
      return r.ok && r.frame.columns.revenue;
    };
    expect(await ids({})).toEqual([10, 5, 7]);
    expect(await ids({ from: 2 })).toEqual([5]);
    expect(await ids({ to: 1 })).toEqual([10]);
    expect(await ids({ from: 1, to: 2 })).toEqual([10, 5]);
  });

  it("matches rows without a value by an empty item in a list", async () => {
    const { doc, engine } = setup();
    const r = await engine.runDataset(doc, "sales", { variables: { regions: ["south", null] } });
    expect(r.ok && r.frame.columns.revenue).toEqual([5]);
    expect(filterRows("in", [null, "b"])).toEqual([null, null, "b"]);
  });

  it("tells empty from not empty, and includes the last day of a range whole", () => {
    expect(filterRows("isEmpty")).toEqual([null, null, ""]);
    expect(filterRows("notEmpty")).toEqual(["a", "b", "2026-01-31T22:00:00Z"]);
    expect(filterRows("between", ["2026-01-01", "2026-01-31"])).toEqual(["2026-01-31T22:00:00Z"]);
    expect(filterRows("between", ["2026-01-01", "2026-01-30"])).toEqual([]);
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
