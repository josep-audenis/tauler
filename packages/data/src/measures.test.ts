import { evaluateExpression, matchColorRule, parseExpression } from "@tauler/core";
import { describe, expect, it } from "vitest";
import { aggregateValues, applyTransforms, fromRows, toRows } from "./index.js";

const contracts = fromRows([
  { id: "c1", region: "North", owner: "Ana", value: 100, signed: "2026-02-14" },
  { id: "c2", region: "North", owner: "Ana", value: 50, signed: "2026-05-02" },
  { id: "c3", region: "South", owner: "Bo", value: 70, signed: "2026-05-30" },
  { id: "c4", region: "East", owner: null, value: 20, signed: "2025-11-09" },
  { id: "c5", region: "West", owner: "Cy", value: 10, signed: null },
]);

describe("countDistinct", () => {
  it("counts different non-empty values", () => {
    expect(aggregateValues(["a", "b", "a", null, undefined, "c"], "countDistinct")).toBe(3);
    const out = applyTransforms(contracts, [
      {
        type: "aggregate",
        groupBy: ["region"],
        measures: [
          { field: "owner", operation: "countDistinct", as: "owners" },
          { field: "id", operation: "count", as: "contracts" },
        ],
      },
    ]);
    expect(toRows(out)).toEqual([
      { region: "North", owners: 1, contracts: 2 },
      { region: "South", owners: 1, contracts: 1 },
      { region: "East", owners: 0, contracts: 1 },
      { region: "West", owners: 1, contracts: 1 },
    ]);
  });
});

describe("contains", () => {
  it("matches text case-insensitively and never matches empty values", () => {
    const pick = (value: unknown) =>
      applyTransforms(contracts, [
        { type: "filter", field: "owner", operator: "contains", value: value as never },
      ]).columns.id;
    expect(pick("an")).toEqual(["c1", "c2"]);
    expect(pick("")).toEqual(["c1", "c2", "c3", "c5"]);
    expect(pick(null)).toEqual([]);
    const byNumber = applyTransforms(contracts, [
      { type: "filter", field: "value", operator: "contains", value: 0 },
    ]);
    expect(byNumber.columns.id).toEqual(["c1", "c2", "c3", "c4", "c5"]);
  });

  it("colours table cells by text", () => {
    const rules = [
      { operator: "contains", value: "urgent", color: "#f00" },
      { operator: "eq", value: "Done", color: "#0a0" },
      { operator: "gt", value: 10, color: "#00f" },
    ] as const;
    expect(matchColorRule("Very URGENT", [...rules])).toBe("#f00");
    expect(matchColorRule("Done", [...rules])).toBe("#0a0");
    expect(matchColorRule(11, [...rules])).toBe("#00f");
    expect(matchColorRule("11", [rules[2]])).toBeUndefined();
    expect(matchColorRule(null, [...rules])).toBeUndefined();
  });
});

describe("top", () => {
  const byRegion = (count: number, other?: string) =>
    applyTransforms(contracts, [
      {
        type: "aggregate",
        groupBy: ["region"],
        measures: [{ field: "value", operation: "sum", as: "total" }],
      },
      { type: "top", field: "region", by: "total", count, ...(other ? { other } : {}) },
    ]);

  it("keeps the highest rows and merges the rest into one", () => {
    expect(toRows(byRegion(2))).toEqual([
      { region: "North", total: 150 },
      { region: "South", total: 70 },
      { region: "Other", total: 30 },
    ]);
    expect(byRegion(1, "Rest").columns.region).toEqual(["North", "Rest"]);
  });

  it("adds no Other row when nothing is left over", () => {
    expect(byRegion(4).columns.region).toEqual(["North", "South", "East", "West"]);
    expect(byRegion(9).rowCount).toBe(4);
  });

  it("puts empty values last and leaves other columns empty on the merged row", () => {
    const frame = fromRows([
      { code: 1, total: null, note: "x" },
      { code: 2, total: 5, note: "y" },
      { code: 3, total: 9, note: "z" },
    ]);
    const out = applyTransforms(frame, [{ type: "top", field: "code", by: "total", count: 1 }]);
    expect(toRows(out)).toEqual([
      { code: "3", total: 9, note: "z" },
      { code: "Other", total: 5, note: null },
    ]);
    expect(out.fields.find((f) => f.name === "code")?.type).toBe("string");
    expect(out.fields.find((f) => f.name === "note")).toEqual({
      name: "note",
      type: "string",
      nullable: true,
    });
  });

  it("names missing fields", () => {
    expect(() =>
      applyTransforms(contracts, [{ type: "top", field: "nope", by: "value", count: 2 }]),
    ).toThrow(/nope/);
  });
});

describe("date periods", () => {
  const run = (expression: string, row: Record<string, unknown>) =>
    evaluateExpression(parseExpression(expression), row);

  it("truncate dates to the first day of their year, quarter or month", () => {
    const row = { d: "2026-08-17", ts: "2026-11-30T23:10:00Z" };
    expect(run("date_trunc('year', d)", row)).toBe("2026-01-01");
    expect(run("date_trunc('quarter', d)", row)).toBe("2026-07-01");
    expect(run("date_trunc('month', ts)", row)).toBe("2026-11-01");
    expect(run("quarter(d)", row)).toBe(3);
    expect(run("date_trunc('month', d)", { d: null })).toBeNull();
    expect(run("date_trunc(u, d)", { u: "decade", d: "2026-08-17" })).toBeNull();
    expect(() => parseExpression("date_trunc('decade', d)")).toThrow(
      /'year', 'quarter', 'month', 'week', 'day'/,
    );
  });

  it("truncate dates to the Monday of their week, or to the day", () => {
    const week = (d: string) => run("date_trunc('week', d)", { d });
    expect(week("2026-08-17")).toBe("2026-08-17"); // a Monday
    expect(week("2026-08-23T23:10:00Z")).toBe("2026-08-17"); // the Sunday after
    expect(week("2026-08-24")).toBe("2026-08-24");
    expect(week("2027-01-01")).toBe("2026-12-28"); // across a year
    expect(week("2028-03-01")).toBe("2028-02-28"); // across a leap day
    expect(run("date_trunc('day', ts)", { ts: "2026-11-30T23:10:00Z" })).toBe("2026-11-30");
    for (const d of ["2026-02-31", "2026-13-01", "soon", null])
      for (const unit of ["week", "day"])
        expect(run("date_trunc(unit, d)", { unit, d })).toBeNull();
  });

  it("group rows by quarter as dates", () => {
    const out = applyTransforms(contracts, [
      { type: "calculate", as: "quarter", expression: "date_trunc('quarter', signed)" },
      {
        type: "aggregate",
        groupBy: ["quarter"],
        measures: [{ field: "id", operation: "count", as: "n" }],
      },
      { type: "sort", by: [{ field: "quarter" }] },
    ]);
    expect(toRows(out)).toEqual([
      { quarter: "2025-10-01", n: 1 },
      { quarter: "2026-01-01", n: 1 },
      { quarter: "2026-04-01", n: 2 },
      { quarter: null, n: 1 },
    ]);
    expect(out.fields[0]).toMatchObject({ name: "quarter", type: "date" });
  });
});
