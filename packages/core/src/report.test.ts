import { describe, expect, it } from "vitest";
import {
  bindVariables,
  createDashboard,
  currentVariables,
  datasetRuns,
  datasetVariables,
  pageOf,
  resolveVariables,
  scaleColor,
  variableRefs,
  widgetDataKey,
} from "./index.js";

/** Errors of a command result ([] on success), for readable assertions. */
const errorsOf = (r: { ok: boolean } & ({ ok: true } | { ok: false; errors: unknown[] })) =>
  r.ok ? [] : r.errors;

function report() {
  const dash = createDashboard({ id: "r", title: "Report" });
  const res = dash.transaction([
    { type: "source.add", payload: { id: "db", adapter: "postgres", connectionRef: "db" } },
    { type: "variable.add", payload: { id: "region", type: "string", multiple: true } },
    { type: "variable.add", payload: { id: "year", type: "number", default: 2026 } },
    {
      type: "dataset.add",
      payload: {
        id: "sales",
        source: "db",
        query: { sql: "select * from sales where year = $1", params: [{ $var: "year" }] },
        transforms: [
          { type: "filter", field: "region", operator: "in", value: { $var: "region" } },
        ],
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "kpi",
        type: "kpi",
        dataset: "sales",
        encoding: { value: { field: "revenue" } },
      },
    },
    {
      type: "widget.add",
      payload: { id: "pick", type: "slicer", options: { variable: "region" } },
    },
  ]);
  expect(errorsOf(res)).toEqual([]);
  return dash;
}

describe("variables", () => {
  it("finds, binds and resolves variable references", () => {
    const doc = report().document;
    const sales = doc.datasets.sales;
    if (!sales) throw new Error("no dataset");
    expect(datasetVariables(sales)).toEqual(["region", "year"]);
    expect(variableRefs({ a: [{ $var: "x" }, { $var: "y", other: 1 }] })).toEqual(new Set(["x"]));
    const values = resolveVariables(doc, { region: ["north"] });
    expect(values).toEqual({ ok: true, value: { region: ["north"], year: 2026 }, warnings: [] });
    expect(bindVariables(sales.query, { year: 2025 })).toEqual({
      sql: "select * from sales where year = $1",
      params: [2025],
    });
    // Bound values are JSON values: a string can never become part of the SQL text.
    expect(
      bindVariables({ sql: "x", params: [{ $var: "s" }] }, { s: "'; drop table x; --" }),
    ).toEqual({
      sql: "x",
      params: ["'; drop table x; --"],
    });
  });

  it("rejects runtime values that do not fit the definition", () => {
    const doc = report().document;
    const bad = resolveVariables(doc, { region: "north", year: "2026", nope: 1 });
    expect(!bad.ok && bad.errors.map((e) => [e.code, e.path])).toEqual([
      ["INVALID_VARIABLE_VALUE", "/variables/region"],
      ["INVALID_VARIABLE_VALUE", "/variables/year"],
      ["UNKNOWN_VARIABLE", "/variables/nope"],
    ]);
    expect(resolveVariables(doc, { region: [], year: null }).ok).toBe(true);
  });

  it("validates references from datasets, slicers and click interactions", () => {
    const dash = report();
    const removed = dash.execute({ type: "variable.remove", payload: { id: "region" } });
    expect(!removed.ok && removed.errors.map((e) => e.path)).toEqual([
      "/datasets/sales",
      "/widgets/pick/options/variable",
    ]);
    const click = dash.execute({
      type: "widget.update",
      payload: {
        id: "kpi",
        changes: { interactions: { click: { variable: "missing", channel: "value" } } },
      },
    });
    expect(!click.ok && click.errors[0]?.code).toBe("UNKNOWN_VARIABLE");
    const badDefault = dash.execute({
      type: "variable.update",
      payload: { id: "year", changes: { default: "x" } },
    });
    expect(!badDefault.ok && badDefault.errors[0]?.code).toBe("INVALID_VARIABLE_VALUE");
  });
});

describe("dataset runs", () => {
  it("runs a dataset once for its widgets, and again for a slicer it filters itself", () => {
    const dash = report();
    const add = (id: string, more: object) => ({
      type: "widget.add" as const,
      payload: { id, type: "table", ...more },
    });
    expect(
      errorsOf(
        dash.transaction([
          { type: "page.add", payload: { id: "one", title: "One" } },
          { type: "page.add", payload: { id: "two", title: "Two" } },
          { type: "dataset.add", payload: { id: "other", source: "db", query: {} } },
          { type: "dataset.add", payload: { id: "unused", source: "db", query: {} } },
          add("again", { dataset: "sales" }),
          add("second", { dataset: "other", page: "two" }),
          {
            type: "widget.update",
            payload: {
              id: "pick",
              changes: { dataset: "sales", encoding: { field: { field: "region" } } },
            },
          },
        ]),
      ),
    ).toEqual([]);
    const doc = dash.document;
    const sales = { key: "sales", dataset: "sales", unset: {} };
    const slicer = { key: '["sales",["region"]]', dataset: "sales", unset: { region: null } };
    const other = { key: "other", dataset: "other", unset: {} };
    expect(datasetRuns(doc, { page: "one" })).toEqual([slicer, sales]);
    expect(datasetRuns(doc, { page: "two" })).toEqual([other]);
    expect(datasetRuns(doc)).toEqual([slicer, other, sales]);
    expect(datasetRuns(doc, { all: true }).map((r) => r.key)).toEqual([
      slicer.key,
      "other",
      "sales",
      "unused",
    ]);
    const keyOf = (id: string) => widgetDataKey(doc, doc.widgets[id] ?? { type: "none" });
    expect([keyOf("kpi"), keyOf("pick"), keyOf("nothing")]).toEqual([
      "sales",
      slicer.key,
      undefined,
    ]);
  });

  it("gives the values a viewer uses, the same when they are given back", () => {
    const doc = report().document;
    const values = currentVariables(doc, { region: "not-a-list", gone: 1 });
    expect(values).toEqual({ region: [], year: 2026 });
    expect(currentVariables(doc, { ...values, year: null })).toEqual({ region: [], year: null });
  });
});

describe("pages", () => {
  it("moves existing widgets onto the first page and keeps pages independent", () => {
    const dash = report();
    expect(
      dash.execute({ type: "page.add", payload: { id: "overview", title: "Overview" } }).ok,
    ).toBe(true);
    expect(dash.document.layout.items.map((i) => i.page)).toEqual(["overview", "overview"]);
    expect(
      dash.execute({ type: "page.add", payload: { id: "detail", title: "Detail", position: 0 } })
        .ok,
    ).toBe(true);
    // Reordering pinned every widget to its page instead of letting them follow "the first page".
    expect(dash.document.pages?.map((p) => p.id)).toEqual(["detail", "overview"]);
    expect(dash.document.layout.items.every((i) => i.page === "overview")).toBe(true);

    // Same cell on another page is not an overlap; new widgets start at the top of their page.
    const added = dash.execute({
      type: "widget.add",
      payload: { id: "t", type: "text", options: { content: "hi" }, page: "detail" },
    });
    expect(errorsOf(added)).toEqual([]);
    expect(dash.document.layout.items.find((i) => i.widgetId === "t")).toMatchObject({
      x: 0,
      y: 0,
      page: "detail",
    });

    // Moving with push only pushes widgets on the target page.
    const moved = dash.execute({
      type: "layout.move",
      payload: { widgetId: "kpi", x: 0, y: 0, page: "detail", collision: "push" },
    });
    expect(errorsOf(moved)).toEqual([]);
    const item = (id: string) => dash.document.layout.items.find((i) => i.widgetId === id);
    expect([item("kpi")?.y, item("t")?.y, pageOf(dash.document, item("pick") ?? {})]).toEqual([
      0,
      2,
      "overview",
    ]);
  });

  it("refuses removing pages with widgets and drops the page list when the last one goes", () => {
    const dash = report();
    dash.execute({ type: "page.add", payload: { id: "a", title: "A" } });
    const full = dash.execute({ type: "page.remove", payload: { id: "a" } });
    expect(!full.ok && full.errors[0]).toMatchObject({
      code: "PAGE_NOT_EMPTY",
      details: { widgets: ["kpi", "pick"] },
    });
    dash.execute({ type: "page.add", payload: { id: "b", title: "B" } });
    expect(dash.execute({ type: "page.remove", payload: { id: "b" } }).ok).toBe(true);
    expect(dash.execute({ type: "page.update", payload: { id: "a", title: "Renamed" } }).ok).toBe(
      true,
    );
    expect(dash.document.pages).toEqual([{ id: "a", title: "Renamed" }]);
    const unknown = dash.execute({
      type: "layout.move",
      payload: { widgetId: "kpi", x: 0, y: 9, page: "zzz" },
    });
    expect(!unknown.ok && unknown.errors[0]?.code).toBe("UNKNOWN_PAGE");
  });
});

describe("colour scales", () => {
  it("interpolates between stops and clamps to fixed bounds", () => {
    const scale = { min: "#000000", max: "#ffffff" };
    expect(scaleColor(5, scale, { min: 0, max: 10 })).toBe("#808080");
    expect(scaleColor(50, { ...scale, maxValue: 10 }, { min: 0, max: 100 })).toBe("#ffffff");
    expect(scaleColor(5, { ...scale, mid: "#ff0000" }, { min: 0, max: 10 })).toBe("#ff0000");
    expect(scaleColor("x", scale, { min: 0, max: 1 })).toBeUndefined();
  });
});
