import { describe, expect, it } from "vitest";
import { applyTransforms, fromRows, toRows } from "./index.js";

const frame = fromRows([
  { id: 1, region: "north", revenue: 30 },
  { id: 2, region: "south", revenue: null },
  { id: 3, region: "north", revenue: 10 },
  { id: 4, region: "west", revenue: 30 },
]);

describe("column-based transforms", () => {
  it("sort stably: empty values last ascending, first descending (as in PostgreSQL)", () => {
    const desc = applyTransforms(frame, [
      { type: "sort", by: [{ field: "revenue", order: "desc" }] },
    ]);
    expect(desc.columns.id).toEqual([2, 1, 4, 3]);
    const asc = applyTransforms(frame, [{ type: "sort", by: [{ field: "revenue" }] }]);
    expect(asc.columns.id).toEqual([3, 1, 4, 2]);
  });

  it("filter rows, keep fields and limit without changing field types", () => {
    const out = applyTransforms(frame, [
      { type: "filter", field: "revenue", operator: "notNull" },
      { type: "select", fields: ["region", "revenue", "region"] },
      { type: "limit", count: 2 },
    ]);
    expect(toRows(out)).toEqual([
      { region: "north", revenue: 30 },
      { region: "north", revenue: 10 },
    ]);
    expect(out.fields).toEqual(frame.fields.filter((f) => f.name !== "id"));
    const none = applyTransforms(frame, [
      { type: "filter", field: "id", operator: "gt", value: 9 },
    ]);
    expect([none.rowCount, none.columns.region, none.fields]).toEqual([0, [], frame.fields]);
  });

  it("calculate a field last, replacing one of the same name", () => {
    const out = applyTransforms(frame, [
      { type: "calculate", as: "region", expression: "revenue * 2" },
    ]);
    expect(out.fields.map((f) => f.name)).toEqual(["id", "revenue", "region"]);
    expect(out.columns.region).toEqual([60, null, 20, 60]);
    expect(out.fields.at(-1)).toMatchObject({ type: "integer", nullable: true });
  });
});
