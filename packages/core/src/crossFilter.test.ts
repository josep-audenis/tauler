import { describe, expect, it } from "vitest";
import { type CrossFilterOptions, createDashboard, crossFilterCommands } from "./index.js";

function report() {
  const dash = createDashboard({ title: "Sales" });
  const res = dash.transaction([
    { type: "source.add", payload: { id: "db", adapter: "memory", connectionRef: "main" } },
    {
      type: "dataset.add",
      payload: {
        id: "sales",
        source: "db",
        query: { table: "sales" },
        fieldInfo: { region_name: { origin: "regions.name" }, day: { origin: "sales.day" } },
      },
    },
    {
      type: "dataset.add",
      payload: {
        id: "targets",
        source: "db",
        query: { table: "targets" },
        fieldInfo: { area: { origin: "regions.name" }, due: { origin: "targets.due" } },
        transforms: [{ type: "limit", count: 5 }],
      },
    },
    { type: "dataset.add", payload: { id: "costs", source: "db", query: { table: "costs" } } },
    {
      type: "widget.add",
      payload: {
        id: "bars",
        type: "bar-chart",
        dataset: "sales",
        encoding: { x: { field: "region_name" }, y: { field: "revenue" } },
      },
    },
    { type: "widget.add", payload: { id: "list", type: "table", dataset: "targets" } },
  ]);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  return dash;
}

const apply = (
  dash: ReturnType<typeof report>,
  channel: string,
  options?: CrossFilterOptions,
  widget = "bars",
) => {
  const commands = crossFilterCommands(dash.document, widget, channel, options);
  const res = dash.transaction(commands);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  return dash.document;
};

describe("crossFilterCommands", () => {
  it("filters datasets whose field has the same origin, whatever they call it", () => {
    const doc = apply(report(), "x");
    expect(doc.variables).toEqual({ region_name: { type: "string", multiple: true } });
    expect(doc.widgets.bars?.interactions?.click).toMatchObject({
      variable: "region_name",
      channel: "x",
    });
    // After the steps there are, and not in the clicked chart's own dataset, which only it shows.
    expect(doc.datasets.targets?.transforms).toEqual([
      { type: "limit", count: 5 },
      { type: "filter", field: "area", operator: "in", value: { $var: "region_name" } },
    ]);
    expect(doc.datasets.sales?.transforms).toBeUndefined();
    expect(doc.datasets.costs?.transforms).toBeUndefined();
  });

  it("falls back on fields of the same name in the same source, and picks a free variable", () => {
    const dash = report();
    dash.execute({ type: "variable.add", payload: { id: "region_name", type: "string" } });
    dash.execute({
      type: "dataset.update",
      payload: { id: "sales", changes: { fieldInfo: { region_name: null } } },
    });
    const fields = { sales: ["region_name"], costs: ["region_name", "cost"], targets: ["area"] };
    const doc = apply(dash, "x", { fields });
    expect(doc.widgets.bars?.interactions?.click?.variable).toBe("region_name-1");
    expect(doc.datasets.costs?.transforms).toMatchObject([{ field: "region_name" }]);
    expect(doc.datasets.targets?.transforms).toHaveLength(1);
  });

  it("sets both ends of a clicked period", () => {
    const dash = report();
    dash.transaction([
      {
        type: "widget.setEncoding",
        payload: { id: "bars", channel: "x", value: { field: "day", timeUnit: "month" } },
      },
      {
        type: "dataset.update",
        payload: { id: "targets", changes: { fieldInfo: { due: { origin: "sales.day" } } } },
      },
    ]);
    const doc = apply(dash, "x");
    expect(doc.variables).toEqual({ day_from: { type: "date" }, day_to: { type: "date" } });
    expect(doc.widgets.bars?.interactions?.click).toMatchObject({
      variable: "day_from",
      endVariable: "day_to",
    });
    expect(doc.datasets.targets?.transforms?.[1]).toEqual({
      type: "filter",
      field: "due",
      operator: "between",
      value: [{ $var: "day_from" }, { $var: "day_to" }],
    });
  });

  it("does nothing when no other widget has the field", () => {
    const { document } = report();
    expect(crossFilterCommands(document, "bars", "y")).toEqual([]);
    expect(crossFilterCommands(document, "bars", "series")).toEqual([]);
    expect(crossFilterCommands(document, "nope", "x")).toEqual([]);
  });
});
