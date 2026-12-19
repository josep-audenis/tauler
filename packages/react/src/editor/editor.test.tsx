// @vitest-environment jsdom
import {
  barChartWidget,
  createDashboard,
  kpiWidget,
  lineChartWidget,
  optionsJsonSchema,
} from "@tauler/core";
import { createDataEngine, fromRows, memoryAdapter } from "@tauler/data";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DashboardEditor, type JsonSchema, SchemaForm, suggestEncoding } from "./index.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const rows = [
  { month: "2026-01-01", region: "north", revenue: 100 },
  { month: "2026-02-01", region: "south", revenue: 150 },
];

function setup() {
  const dash = createDashboard({ title: "Edit me" });
  const res = dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "dataset.add", payload: { id: "sales", source: "mem", query: { table: "sales" } } },
    {
      type: "widget.add",
      payload: {
        id: "total",
        type: "kpi",
        title: "Total",
        dataset: "sales",
        encoding: { value: { field: "revenue" } },
      },
    },
  ]);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  const provider = createDataEngine({
    adapters: [memoryAdapter],
    connections: () => ({ tables: { sales: rows } }),
  });
  render(<DashboardEditor dashboard={dash} provider={provider} />);
  return dash;
}

function emptySetup() {
  const dash = createDashboard({ title: "Empty" });
  const provider = createDataEngine({
    adapters: [memoryAdapter],
    connections: () => ({ tables: {} }),
  });
  return { dash, provider };
}

describe("SchemaForm", () => {
  it("emits merge patches: nested values, and null to reset", () => {
    const onChange = vi.fn();
    const schema = optionsJsonSchema(kpiWidget) as JsonSchema;
    const { rerender } = render(<SchemaForm schema={schema} value={{}} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Aggregation"), { target: { value: "avg" } });
    expect(onChange).toHaveBeenLastCalledWith({ aggregate: "avg" });

    rerender(<SchemaForm schema={schema} value={{ aggregate: "avg" }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Aggregation"), { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({ aggregate: null });

    fireEvent.change(screen.getByLabelText("Style"), { target: { value: "currency" } });
    expect(onChange).toHaveBeenLastCalledWith({ value: { format: { style: "currency" } } });
  });
});

describe("suggestEncoding", () => {
  const frame = fromRows(rows);
  it("binds KPI dates and splits complete repeated time series only", () => {
    expect(suggestEncoding(kpiWidget, frame).date).toEqual({ field: "month" });
    const complete = rows.flatMap((row) =>
      ["north", "south"].map((region) => ({ ...row, region })),
    );
    expect(suggestEncoding(lineChartWidget, fromRows(complete)).series).toEqual({
      field: "region",
    });
    expect(suggestEncoding(lineChartWidget, fromRows(complete.slice(1))).series).toBeUndefined();
  });
  it("puts time on x for lines and a category on x for bars", () => {
    expect(suggestEncoding(lineChartWidget, frame)).toEqual({
      x: { field: "month" },
      y: { field: "revenue" },
    });
    expect(suggestEncoding(barChartWidget, frame)).toEqual({
      x: { field: "region" },
      y: { field: "revenue" },
    });
  });
});

describe("DashboardEditor", () => {
  it("uses the standard empty canvas message when no content is supplied", () => {
    const { dash, provider } = emptySetup();
    render(<DashboardEditor dashboard={dash} provider={provider} />);
    expect(screen.getByText("Add a visual from the left panel to start.")).toBeTruthy();
  });

  it("renders custom empty canvas and palette labels without changing visual names", () => {
    const { dash, provider } = emptySetup();
    render(
      <DashboardEditor
        dashboard={dash}
        provider={provider}
        emptyCanvas={<strong>Start with your data</strong>}
        renderVisualLabel={(type, name) => <span data-type={type}>Draw {name}</span>}
      />,
    );
    expect(screen.getByText("Start with your data")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Line chart" }).textContent).toBe("Draw Line chart");
  });

  it("gives an empty-canvas callback an add action only when widgets are allowed", () => {
    const { dash, provider } = emptySetup();
    const renderEmpty = (add: ((type: string) => void) | undefined) => (
      <button type="button" disabled={!add} onClick={() => add?.("text")}>
        Add text
      </button>
    );
    const { rerender } = render(
      <DashboardEditor dashboard={dash} provider={provider} emptyCanvas={renderEmpty} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add text" }));
    expect(dash.document.widgets["text-1"]?.type).toBe("text");

    const empty = createDashboard({ title: "Locked" });
    rerender(
      <DashboardEditor
        dashboard={empty}
        provider={provider}
        permissions={{ canAddWidgets: false }}
        emptyCanvas={renderEmpty}
      />,
    );
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add text" }).disabled).toBe(true);
  });

  it("adds a visual with fields bound from the palette, through commands", async () => {
    const dash = setup();
    await screen.findByText("250");
    fireEvent.click(screen.getByRole("button", { name: "Bar chart" }));
    const added = dash.document.widgets["bar-chart-1"];
    expect(added).toMatchObject({
      type: "bar-chart",
      dataset: "sales",
      encoding: { x: { field: "region" }, y: { field: "revenue" } },
    });
    // Placed below existing content, never overlapping.
    const kpi = dash.document.layout.items.find((i) => i.widgetId === "total");
    expect(dash.document.layout.items.find((i) => i.widgetId === "bar-chart-1")).toMatchObject({
      x: 0,
      y: kpi?.h,
    });
  });

  it("changes a visual's type from the inspector, keeping compatible bindings", async () => {
    const dash = setup();
    fireEvent.focus(await screen.findByRole("region", { name: "Total" }));
    fireEvent.change(screen.getByLabelText("Visual type"), { target: { value: "table" } });
    expect(dash.document.widgets.total).toMatchObject({ type: "table", dataset: "sales" });
  });

  it("edits formatting through the generated format pane", async () => {
    const dash = setup();
    fireEvent.focus(await screen.findByRole("region", { name: "Total" }));
    fireEvent.click(screen.getByRole("tab", { name: "Format" }));
    fireEvent.change(screen.getByLabelText("Aggregation"), { target: { value: "max" } });
    expect(dash.document.widgets.total?.options).toEqual({ aggregate: "max" });
    await waitFor(() =>
      expect(document.querySelector(".tauler-kpi-value")?.textContent).toBe("150"),
    );
  });

  it("moves with the keyboard, deletes, and undoes with Ctrl+Z", async () => {
    const dash = setup();
    const frame = await screen.findByRole("region", { name: "Total" });
    fireEvent.focus(frame);
    fireEvent.keyDown(frame, { key: "ArrowRight" });
    expect(dash.document.layout.items[0]).toMatchObject({ x: 1 });
    fireEvent.keyDown(frame, { key: "Delete" });
    expect(dash.document.widgets.total).toBeUndefined();
    act(() => {
      fireEvent.keyDown(screen.getByRole("main"), { key: "z", ctrlKey: true });
    });
    expect(dash.document.widgets.total).toBeDefined();
    expect(dash.document.layout.items[0]).toMatchObject({ x: 1 });
  });

  it("reports a rejected command in the status bar and leaves the document unchanged", async () => {
    const dash = setup();
    fireEvent.focus(await screen.findByRole("region", { name: "Total" }));
    fireEvent.click(screen.getByRole("tab", { name: "Format" }));
    const before = dash.revision;
    const position = document.querySelector<HTMLElement>(".tauler-position");
    if (!position) throw new Error("no position inputs");
    const width = within(position).getByLabelText("Width");
    fireEvent.change(width, { target: { value: "99" } });
    fireEvent.blur(width);
    expect(dash.revision).toBe(before);
    expect(screen.getByRole("status").textContent).toMatch(/failed/);
  });
});

describe("report features in the editor", () => {
  it("adds pages and places new visuals on the current one", async () => {
    const dash = setup();
    fireEvent.click(screen.getByRole("button", { name: "Add page" }));
    expect(dash.document.pages?.map((p) => p.title)).toEqual(["Page 1", "Page 2"]);
    expect(screen.getByRole("tab", { name: "Page 2" }).getAttribute("aria-selected")).toBe("true");
    // The KPI stays on page 1, so page 2's canvas is empty.
    expect(screen.queryByRole("region", { name: "Total" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Text box" }));
    const text = dash.document.layout.items.find(
      (i) => dash.document.widgets[i.widgetId]?.type === "text",
    );
    expect(text?.page).toBe("page2");
    fireEvent.click(screen.getByRole("tab", { name: "Page 1" }));
    expect(screen.getByRole("region", { name: "Total" })).toBeTruthy();
  });

  it("defines a variable, binds a slicer to it and sets a click filter", async () => {
    const dash = setup();
    fireEvent.click(screen.getByRole("button", { name: "+ Variable" }));
    fireEvent.change(screen.getByLabelText("Variable name"), { target: { value: "region" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(dash.document.variables).toEqual({ region: { type: "string" } });

    fireEvent.click(screen.getByRole("button", { name: "Slicer" }));
    const slicerId = Object.keys(dash.document.widgets).find(
      (id) => dash.document.widgets[id]?.type === "slicer",
    );
    if (!slicerId) throw new Error("no slicer");
    fireEvent.click(screen.getByRole("tab", { name: "Format" }));
    fireEvent.change(screen.getByLabelText("Variable"), { target: { value: "region" } });
    expect(dash.document.widgets[slicerId]?.options).toEqual({ variable: "region" });

    fireEvent.focus(screen.getByRole("region", { name: "Total" }));
    fireEvent.click(screen.getByRole("tab", { name: "Data" }));
    // KPIs have no click interaction; switch to a table, which does.
    fireEvent.change(screen.getByLabelText("Visual type"), { target: { value: "table" } });
    await waitFor(() => expect(screen.getByLabelText("Set variable")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Set variable"), { target: { value: "region" } });
    await waitFor(() =>
      expect(dash.document.widgets.total?.interactions?.click?.variable).toBe("region"),
    );
  });
});
