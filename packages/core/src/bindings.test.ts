import { describe, expect, it } from "vitest";
import {
  autoTitle,
  createDashboard,
  parseDashboard,
  periodName,
  periodRange,
  resolveVariables,
  variableDefault,
} from "./index.js";

describe("periods", () => {
  it.each([
    ["day", "2026-05-14T09:00:00Z", "2026-05-14", ["2026-05-14", "2026-05-14"]],
    ["week", "2026-05-14", "2026-05-11", ["2026-05-11", "2026-05-17"]],
    ["month", "2024-02-10", "2024-02", ["2024-02-01", "2024-02-29"]],
    ["quarter", "2026-12-31", "2026-Q4", ["2026-10-01", "2026-12-31"]],
    ["year", "2026-05-14", "2026", ["2026-01-01", "2026-12-31"]],
  ] as const)("names a %s and gives its first and last day", (unit, date, name, range) => {
    expect(periodName(unit, date)).toBe(name);
    expect(periodRange(unit, name)).toEqual(range);
    expect(periodRange(unit, date)).toEqual(range);
  });

  it("has no period for what is not a date", () => {
    expect(periodName("month", "soon")).toBeNull();
    expect(periodName("month", null)).toBeNull();
    expect(periodRange("month", "soon")).toBeUndefined();
    expect(periodRange("month", null)).toBeUndefined();
  });
});

function dashboard() {
  const dash = createDashboard();
  const r = dash.transaction([
    { type: "source.add", payload: { id: "s", adapter: "memory" } },
    { type: "dataset.add", payload: { id: "d", source: "s" } },
    {
      type: "widget.add",
      payload: {
        id: "w",
        type: "bar-chart",
        dataset: "d",
        encoding: {
          x: { field: "signed_at", timeUnit: "month" },
          y: { field: "contract", aggregate: "countDistinct" },
        },
      },
    },
  ]);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return dash;
}

describe("binding settings", () => {
  it("shows in automatic titles", () => {
    const widget = dashboard().document.widgets.w;
    expect(widget && autoTitle(widget)).toBe("Distinct contract by signed at (month)");
  });

  it("are dropped by a type that has no use for them, and reported where they do nothing", () => {
    const dash = dashboard();
    dash.execute({ type: "widget.changeType", payload: { id: "w", type: "scatter-chart" } });
    expect(dash.document.widgets.w?.encoding).toEqual({
      x: { field: "signed_at" },
      y: { field: "contract" },
    });
    const r = dash.execute({
      type: "widget.setEncoding",
      payload: { id: "w", channel: "y", value: { field: "n", aggregate: "avg" } },
    });
    expect(r.ok && r.warnings.map((w) => [w.code, w.path])).toEqual([
      ["UNUSED_CHANNEL_SETTING", "/widgets/w/encoding/y/aggregate"],
    ]);
  });

  it("requires the end variable of a click to exist", () => {
    const dash = dashboard();
    dash.execute({ type: "variable.add", payload: { id: "from", type: "date" } });
    const click = (endVariable: string) =>
      dash.execute({
        type: "widget.update",
        payload: {
          id: "w",
          changes: { interactions: { click: { variable: "from", channel: "x", endVariable } } },
        },
      });
    const bad = click("to");
    expect(!bad.ok && bad.errors.map((e) => [e.code, e.path])).toEqual([
      ["UNKNOWN_VARIABLE", "/widgets/w/interactions/click/endVariable"],
    ]);
    dash.execute({ type: "variable.add", payload: { id: "to", type: "date" } });
    expect(click("to").ok).toBe(true);
  });
});

describe("relative date defaults", () => {
  const relative = (bound: string, $period = "last-month") => ({
    type: "date" as const,
    default: { $period, bound },
  });

  it("become the dates of the day the report is opened", () => {
    const today = new Date(2026, 4, 15);
    expect(variableDefault(relative("start"), today)).toBe("2026-04-01");
    expect(variableDefault(relative("end"), today)).toBe("2026-04-30");
    const dash = createDashboard();
    dash.execute({ type: "variable.add", payload: { id: "from", ...relative("start") } });
    const values = resolveVariables(dash.document);
    expect(values.ok && values.value.from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(resolveVariables(dash.document, { from: null })).toMatchObject({
      value: { from: null },
    });
  });

  it("are refused when the period is unknown or the variable is no date", () => {
    const dash = createDashboard();
    for (const variable of [
      relative("start", "last-century"),
      { ...relative("start"), type: "string" as const },
    ]) {
      const r = dash.execute({ type: "variable.add", payload: { id: "v", ...variable } });
      expect(!r.ok && r.errors[0]?.code).toBe("INVALID_VARIABLE_VALUE");
    }
  });
});

it("takes exactly two limits for between", () => {
  const { document } = dashboard();
  const withFilter = (value: unknown) =>
    parseDashboard({
      ...document,
      datasets: {
        d: {
          source: "s",
          transforms: [{ type: "filter", field: "n", operator: "between", value }],
        },
      },
    });
  expect(withFilter([1, null]).ok).toBe(true);
  const bad = withFilter(1);
  expect(!bad.ok && bad.errors.map((e) => [e.code, e.path])).toEqual([
    ["SCHEMA_VIOLATION", "/datasets/d/transforms/0/value"],
  ]);
});
