import { describe, expect, it } from "vitest";
import { autoTitle, beginEdit, createDashboard, openDashboard, parseDashboard } from "./index.js";

describe("autoTitle", () => {
  const enc = (fields: Record<string, string>) =>
    Object.fromEntries(Object.entries(fields).map(([k, field]) => [k, { field }]));

  it("names what a widget shows", () => {
    expect(
      autoTitle({ type: "bar-chart", encoding: enc({ x: "region", y: "contract_value" }) }),
    ).toBe("Contract value by region");
    expect(
      autoTitle({
        type: "line-chart",
        encoding: enc({ x: "month", y: "revenue", series: "region" }),
      }),
    ).toBe("Revenue by month and region");
    expect(
      autoTitle({ type: "combo-chart", encoding: enc({ x: "m", y: "revenue", y2: "orders" }) }),
    ).toBe("Revenue and orders by m");
    expect(autoTitle({ type: "scatter-chart", encoding: enc({ x: "cost", y: "revenue" }) })).toBe(
      "Revenue vs cost",
    );
    expect(
      autoTitle({ type: "pie-chart", encoding: enc({ category: "status", value: "n" }) }),
    ).toBe("N by status");
    expect(
      autoTitle({ type: "funnel-chart", encoding: enc({ category: "stage", value: "deals" }) }),
    ).toBe("Deals by stage");
    expect(
      autoTitle({
        type: "treemap",
        encoding: enc({ category: "family", detail: "product", value: "revenue" }),
      }),
    ).toBe("Revenue by family and product");
    const levels = {
      category: "family",
      detail: "product",
      detail2: "size",
      detail3: "colour",
      value: "revenue",
    };
    for (const type of ["treemap", "sunburst"])
      expect(autoTitle({ type, encoding: enc(levels) })).toBe(
        "Revenue by family, product, size and colour",
      );
    expect(
      autoTitle({
        type: "heatmap",
        encoding: enc({ rows: "weekday", columns: "hour", values: "visits" }),
      }),
    ).toBe("Visits by weekday and hour");
    expect(
      autoTitle({
        type: "region-map",
        encoding: enc({ location: "country", value: "revenue" }),
        options: { aggregate: "avg" },
      }),
    ).toBe("Revenue by country");
    const place = { latitude: "lat", longitude: "lon" };
    expect(
      autoTitle({ type: "pin-map", encoding: enc({ ...place, label: "shop", size: "revenue" }) }),
    ).toBe("Revenue by shop");
    expect(autoTitle({ type: "pin-map", encoding: enc({ ...place, label: "shop" }) })).toBe("Shop");
    expect(autoTitle({ type: "pin-map", encoding: enc(place) })).toBeUndefined();
    const steps = { category: "step", value: "cash" };
    expect(autoTitle({ type: "waterfall-chart", encoding: enc(steps) })).toBe("Cash by step");
    const flows = { from: "department", to: "project", value: "budget" };
    expect(autoTitle({ type: "sankey", encoding: enc(flows) })).toBe(
      "Budget by department and project",
    );
    const spread = { category: "team", value: "days_open" };
    expect(autoTitle({ type: "box-plot", encoding: enc(spread) })).toBe("Days open by team");
    const ages = { value: "customer_age" };
    expect(autoTitle({ type: "histogram", encoding: enc(ages) })).toBe(
      "Distribution of customer age",
    );
    expect(
      autoTitle({
        type: "histogram",
        encoding: enc({ ...ages, measure: "revenue" }),
        options: { aggregate: "avg" },
      }),
    ).toBe("Average revenue by customer age");
    expect(autoTitle({ type: "histogram", encoding: {} })).toBeUndefined();
    const contract = { label: "contract", start: "starts", end: "ends" };
    expect(autoTitle({ type: "timeline", encoding: enc({ ...contract, series: "status" }) })).toBe(
      "Contract by status",
    );
    expect(autoTitle({ type: "timeline", encoding: enc(contract) })).toBe("Contract");
    const prices = { date: "day", open: "open", high: "high", low: "low", close: "close" };
    expect(autoTitle({ type: "candlestick-chart", encoding: enc(prices) })).toBe("Close by day");
    const measures = { value: "quality", value2: "price", value3: "delivery" };
    expect(autoTitle({ type: "radar-chart", encoding: enc(measures) })).toBe(
      "Quality, price and delivery",
    );
    expect(
      autoTitle({ type: "radar-chart", encoding: enc({ series: "supplier", ...measures }) }),
    ).toBe("Quality, price and delivery by supplier");
    expect(
      autoTitle({ type: "radar-chart", encoding: enc({ value: "quality", value2: "price" }) }),
    ).toBeUndefined();
    expect(
      autoTitle({
        type: "kpi",
        encoding: enc({ value: "contracts" }),
        options: { aggregate: "countDistinct" },
      }),
    ).toBe("Distinct contracts");
    expect(autoTitle({ type: "kpi", encoding: { value: { field: "v", title: "value" } } })).toBe(
      "Value",
    );
    expect(autoTitle({ type: "table", dataset: "orders" })).toBe("Orders");
  });

  it("gives nothing until the fields are chosen", () => {
    expect(autoTitle({ type: "bar-chart", encoding: enc({ x: "region" }) })).toBeUndefined();
    expect(autoTitle({ type: "text" })).toBeUndefined();
  });
});

describe("beginEdit", () => {
  it("cancels back to the document it started with, as one undoable change", () => {
    const dash = createDashboard({ title: "Before" });
    const edit = beginEdit(dash);
    expect(edit.changed).toBe(false);
    expect(edit.cancel().ok).toBe(true);
    dash.execute({ type: "dashboard.updateMetadata", payload: { title: "After" } });
    dash.execute({ type: "widget.add", payload: { type: "text", options: { content: "x" } } });
    expect(edit.changed).toBe(true);
    expect(edit.cancel().ok).toBe(true);
    expect(dash.document.metadata.title).toBe("Before");
    expect(Object.keys(dash.document.widgets)).toEqual([]);
    expect(edit.changed).toBe(false);
    dash.undo();
    expect(dash.document.metadata.title).toBe("After");
  });

  it("is unchanged again after undoing back to the start", () => {
    const dash = createDashboard();
    const edit = beginEdit(dash);
    dash.execute({ type: "dashboard.updateMetadata", payload: { title: "X" } });
    dash.undo();
    expect(edit.changed).toBe(false);
  });
});

describe("dashboard ids", () => {
  it("may be any UUID, while ids inside the document still start with a letter", () => {
    const id = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
    const dash = createDashboard({ id });
    expect(parseDashboard(dash.toJSON()).ok).toBe(true);
    expect(openDashboard({ ...dash.toJSON(), id: `f${id.slice(1)}` }).ok).toBe(true);
    for (const bad of ["", "-a", "a/b", "a b", "a".repeat(65)])
      expect(parseDashboard({ ...dash.toJSON(), id: bad }).ok).toBe(false);
    expect(dash.execute({ type: "widget.add", payload: { id, type: "text" } }).ok).toBe(false);
  });
});

describe("dataset fieldInfo", () => {
  it("accepts labels, groups and hints and rejects unknown keys", () => {
    const doc = createDashboard().toJSON();
    const ok = parseDashboard({
      ...doc,
      sources: { s: { adapter: "memory", connectionRef: "main" } },
      datasets: {
        d: {
          source: "s",
          fieldInfo: { status: { label: "Status", group: "Contract", hint: "Current stage." } },
        },
      },
    });
    expect(ok.ok).toBe(true);
    const bad = parseDashboard({
      ...doc,
      sources: { s: { adapter: "memory", connectionRef: "main" } },
      datasets: { d: { source: "s", fieldInfo: { status: { colour: "red" } } } },
    });
    expect(bad.ok).toBe(false);
  });
});
