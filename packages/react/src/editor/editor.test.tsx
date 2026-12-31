// @vitest-environment jsdom
import {
  barChartWidget,
  boxPlotWidget,
  builtinWidgets,
  candlestickChartWidget,
  createDashboard,
  funnelChartWidget,
  heatmapWidget,
  histogramWidget,
  kpiWidget,
  lineChartWidget,
  optionsJsonSchema,
  pinMapWidget,
  radarChartWidget,
  regionMapWidget,
  sankeyWidget,
  sunburstWidget,
  timelineWidget,
  treemapWidget,
  waterfallChartWidget,
} from "@tauler/core";
import { createDataEngine, fromRows, memoryAdapter } from "@tauler/data";
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DashboardEditor,
  type DashboardEditorProps,
  defaultRibbonTabs,
  type JsonSchema,
  ribbonItems,
  SchemaForm,
  suggestEncoding,
} from "./index.js";
import { themePresets } from "./themes.js";
import { visualFamilies } from "./visuals.js";

/** jsdom has no layout: gives the editor a width, as panels float over a narrow one. */
const width = (px: number) =>
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(px);

beforeAll(async () => {
  // The first chart loads ECharts, which can take seconds: not on the time limit of some test.
  await import("../echartsRuntime.js");
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}, 60_000);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const rows = [
  { month: "2026-01-01", region: "north", revenue: 100 },
  { month: "2026-02-01", region: "south", revenue: 150 },
];

/** With the side panels open, unless told otherwise. */
function setup(props: Partial<DashboardEditorProps> = { panels: true }) {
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
  render(<DashboardEditor dashboard={dash} provider={provider} {...props} />);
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

describe("several people", () => {
  it("outlines what the others have selected, and tells the host what is selected here", () => {
    const onSelectionChange = vi.fn();
    const ben = { clientID: 2, name: "Ben", color: "#c2410c", selected: "total" };
    const zoe = { clientID: 3, name: "Zoe", color: "#15803d", selected: null };
    setup({ peers: [ben, zoe], onSelectionChange });
    const total = screen.getByRole("region", { name: "Total" });
    expect(within(total).getByText("Ben").title).toBe("Selected by Ben");
    expect(total.style.getPropertyValue("--te-peer")).toBe("#c2410c");
    expect(screen.queryByText("Zoe")).toBeNull();

    expect(onSelectionChange).toHaveBeenLastCalledWith(null);
    fireEvent.focus(total);
    expect(onSelectionChange).toHaveBeenLastCalledWith("total");
    fireEvent.keyDown(total, { key: "Escape" });
    expect(onSelectionChange).toHaveBeenLastCalledWith(null);
  });
});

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
  it("binds a category and a measure for charts of one number per category", () => {
    for (const def of [
      funnelChartWidget,
      treemapWidget,
      sunburstWidget,
      waterfallChartWidget,
      boxPlotWidget,
    ])
      expect(suggestEncoding(def, frame)).toEqual({
        category: { field: "region" },
        value: { field: "revenue" },
      });
  });
  it("binds the ends of a flow by field name", () => {
    const row = { total: 1, stopover: "x", destination: "y", factor: "z", source: "w" };
    expect(suggestEncoding(sankeyWidget, fromRows([row]))).toEqual({
      from: { field: "source" },
      to: { field: "destination" },
      value: { field: "total" },
    });
  });
  it("binds only a number for histograms", () => {
    expect(suggestEncoding(histogramWidget, frame)).toEqual({ value: { field: "revenue" } });
  });
  it("binds text and dates before numbers for heatmaps", () => {
    const days = fromRows([{ visits: 3, hour: 9, day: "2026-01-01", region: "north" }]);
    expect(suggestEncoding(heatmapWidget, days)).toEqual({
      rows: { field: "region" },
      columns: { field: "day" },
      values: { field: "visits" },
    });
  });
  it("binds the field named like a country for region maps", () => {
    const sales = fromRows([{ region: "EMEA", revenue: 3, ship_country: "ES" }]);
    expect(suggestEncoding(regionMapWidget, sales)).toEqual({
      location: { field: "ship_country" },
      value: { field: "revenue" },
    });
    const plain = fromRows([{ place: "ES", revenue: 3 }]);
    expect(suggestEncoding(regionMapWidget, plain).location).toEqual({ field: "place" });
  });
  it("binds only fields named like coordinates for pin maps", () => {
    const shops = fromRows([{ sales: 3, platform: 1, store_lat: 41.4, store_lng: 2.2 }]);
    expect(suggestEncoding(pinMapWidget, shops)).toEqual({
      latitude: { field: "store_lat" },
      longitude: { field: "store_lng" },
    });
    expect(suggestEncoding(pinMapWidget, frame)).toEqual({});
  });

  it("tells the start from the end of a timeline by field name", () => {
    const row = { id: 7, signed: "2025-12-01", ends_on: "2026-12-31", start_date: "2026-01-01" };
    expect(suggestEncoding(timelineWidget, fromRows([{ ...row, contract: "Acme" }]))).toEqual({
      label: { field: "contract" },
      start: { field: "start_date" },
      end: { field: "ends_on" },
    });
  });

  it("binds only fields named like prices for candlesticks", () => {
    const row = {
      volume: 9,
      flow: 1,
      day_low: 2,
      adj_close: 4,
      high: 5,
      Open: 3,
      day: "2026-01-01",
    };
    expect(suggestEncoding(candlestickChartWidget, fromRows([row]))).toEqual({
      date: { field: "day" },
      open: { field: "Open" },
      high: { field: "high" },
      low: { field: "day_low" },
      close: { field: "adj_close" },
    });
    const capitals = {
      DATE: "2026-01-01",
      OPEN_INTEREST: 9,
      FLOW: 8,
      OPEN: 1,
      HIGH: 2,
      LOW: 3,
      CLOSE: 4,
    };
    expect(suggestEncoding(candlestickChartWidget, fromRows([capitals]))).toEqual({
      date: { field: "DATE" },
      open: { field: "OPEN" },
      high: { field: "HIGH" },
      low: { field: "LOW" },
      close: { field: "CLOSE" },
    });
    expect(suggestEncoding(candlestickChartWidget, frame)).toEqual({ date: { field: "month" } });
  });

  it("binds three different measures for radar charts", () => {
    const scores = fromRows([{ name: "a", quality: 3, price: 4, delivery: 5, support: 2 }]);
    expect(suggestEncoding(radarChartWidget, scores)).toEqual({
      value: { field: "quality" },
      value2: { field: "price" },
      value3: { field: "delivery" },
    });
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
    expect(screen.getByText("Add a visual to start.")).toBeTruthy();
  });

  it("renders custom empty canvas and palette labels without changing visual names", () => {
    const { dash, provider } = emptySetup();
    render(
      <DashboardEditor
        dashboard={dash}
        provider={provider}
        panels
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

  it("adds a visual on the open dataset, not that of the selected visual", async () => {
    const dash = setup();
    dash.execute({
      type: "dataset.add",
      payload: { id: "second", source: "mem", query: { table: "sales" } },
    });
    // The first visual is selected after it is added.
    fireEvent.click(await screen.findByRole("button", { name: "Bar chart" }));
    fireEvent.click(await screen.findByRole("button", { name: /^second/ }));
    fireEvent.click(screen.getByRole("button", { name: "Bar chart" }));
    expect(dash.document.widgets["bar-chart-1"]?.dataset).toBe("sales");
    expect(dash.document.widgets["bar-chart-2"]?.dataset).toBe("second");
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
    const width = within(position).getByLabelText("Column");
    fireEvent.change(width, { target: { value: "99" } });
    fireEvent.blur(width);
    expect(dash.revision).toBe(before);
    expect(screen.getByRole("status").textContent).toMatch(/failed/);
  });
});

describe("the ribbon", () => {
  const group = (name: string) => within(screen.getByRole("group", { name }));
  const button = (scope: ReturnType<typeof group>, name: string) =>
    scope.getByRole<HTMLButtonElement>("button", { name });

  it("formats the selected visual, and resets a toggle pressed twice", async () => {
    const dash = setup();
    const bold = () => button(group("Title"), "Bold title");
    expect(bold().matches(":disabled")).toBe(true);
    fireEvent.focus(await screen.findByRole("region", { name: "Total" }));
    expect(bold().matches(":disabled")).toBe(false);
    fireEvent.click(bold());
    const size = group("Title").getByLabelText("Size");
    fireEvent.change(size, { target: { value: "24" } });
    fireEvent.blur(size);
    fireEvent.click(button(group("Frame"), "Shadow"));
    expect(dash.document.widgets.total?.style).toEqual({
      title: { fontWeight: "bold", fontSize: 24 },
      shadow: true,
    });
    expect(bold().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(bold());
    expect(dash.document.widgets.total?.style?.title).toEqual({ fontSize: 24 });
  });

  it("duplicates and deletes the selected visual, then undoes from where focus lands", async () => {
    const dash = setup();
    fireEvent.focus(await screen.findByRole("region", { name: "Total" }));
    fireEvent.click(button(group("Visual"), "Duplicate"));
    expect(Object.keys(dash.document.widgets)).toHaveLength(2);
    fireEvent.click(button(group("Visual"), "Delete"));
    expect(Object.keys(dash.document.widgets)).toEqual(["total"]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "z", ctrlKey: true });
    expect(Object.keys(dash.document.widgets)).toHaveLength(2);
  });

  it("moves between tabs with the arrow keys, inserts and edits the theme", () => {
    const dash = setup();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Home" }), { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Insert" }));
    fireEvent.click(button(group("Page"), "Blank page"));
    fireEvent.click(button(group("Visuals"), "Text box"));
    expect(dash.document.layout.items.find((i) => i.widgetId === "text-1")?.page).toBe("page2");
    fireEvent.click(screen.getByRole("tab", { name: "Design" }));
    fireEvent.change(group("Text").getByLabelText("Mode"), { target: { value: "dark" } });
    expect(dash.document.theme?.mode).toBe("dark");
  });

  it("collapses to its tabs, and opens again on a tab", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Ribbon controls" }));
    expect(screen.queryByRole("group", { name: "Title" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Home" }));
    expect(screen.getByRole("group", { name: "Title" })).toBeTruthy();
  });

  it("lets people arrange a report without changing its visuals", async () => {
    const dash = createDashboard({ title: "Fixed" });
    dash.execute({
      type: "widget.add",
      payload: { id: "note", type: "text", title: "Note", options: { content: "Hi" } },
    });
    const { provider } = emptySetup();
    const editor = (permissions: object) => (
      <DashboardEditor dashboard={dash} provider={provider} permissions={permissions} panels />
    );
    const off = (el: Element) => el.matches(":disabled");
    const { rerender } = render(
      editor({ canAddWidgets: false, canEditWidgets: false, canEditData: false }),
    );
    fireEvent.click(screen.getByRole("tab", { name: "Design" }));
    expect(off(group("Text").getByLabelText("Mode"))).toBe(true);
    fireEvent.focus(screen.getByRole("region", { name: "Note" }));
    fireEvent.click(screen.getByRole("tab", { name: "Home" }));
    expect(off(button(group("Title"), "Bold title"))).toBe(true);
    expect(off(button(group("Visual"), "Delete"))).toBe(false);
    fireEvent.click(screen.getByRole("tab", { name: "Format" }));
    expect(off(screen.getByLabelText("Text"))).toBe(true);
    expect(off(screen.getByLabelText("Column"))).toBe(false);

    rerender(editor({ canEditLayout: false }));
    expect(off(screen.getByLabelText("Text"))).toBe(false);
    expect(off(screen.getByLabelText("Column"))).toBe(true);
  });

  it("follows permissions, takes the host's tabs and can be hidden", () => {
    const { dash, provider } = emptySetup();
    const editor = (props: object) => (
      <DashboardEditor dashboard={dash} provider={provider} {...props} />
    );
    const { rerender } = render(
      editor({ permissions: { canAddWidgets: false, canEditLayout: false } }),
    );
    fireEvent.click(screen.getByRole("tab", { name: "Insert" }));
    expect(button(group("Visuals"), "Text box").matches(":disabled")).toBe(true);
    expect(button(group("Page"), "Blank page").matches(":disabled")).toBe(true);

    const onClick = vi.fn();
    const rows = [[{ key: "ping", label: "Ping", onClick }, ribbonItems.newPage]];
    const own = { key: "own", label: "Own", groups: [{ label: "Mine", rows }] };
    rerender(editor({ ribbon: [own, ...defaultRibbonTabs] }));
    fireEvent.click(screen.getByRole("tab", { name: "Own" }));
    fireEvent.click(button(group("Mine"), "Ping"));
    expect(onClick.mock.calls[0]?.[0]).toMatchObject({ selected: null, dashboard: dash });

    rerender(editor({ ribbon: false }));
    expect(screen.queryByRole("tablist", { name: "Ribbon" })).toBeNull();
  });
});

describe("galleries and panels", () => {
  const ribbon = () => within(screen.getByRole("tabpanel"));
  const open = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const select = (name: string) => fireEvent.focus(screen.getByRole("region", { name }));
  const dataPanel = () => screen.queryByRole("navigation", { name: /data$/i });
  const inspector = () => screen.queryByRole("complementary", { name: "Inspector" });

  it("puts each visual in one family, and the host's own last", () => {
    const own = { ...kpiWidget, type: "own", displayName: "Own" };
    const widgets = new Map([["own", own], ...builtinWidgets]);
    const families = visualFamilies(widgets);
    expect(families.flatMap(([, defs]) => defs.map((d) => d.type)).sort()).toEqual(
      [...widgets.keys()].sort(),
    );
    expect(families.at(-1)).toEqual(["More", [own]]);
    expect(visualFamilies(builtinWidgets).map(([name]) => name)).not.toContain("More");
  });

  it("pictures every visual on the Insert tab and in its dropdown", () => {
    const dash = setup({});
    open("Insert");
    for (const { displayName } of builtinWidgets.values()) {
      const button = ribbon().getByRole("button", { name: displayName });
      expect(button.querySelector(".tauler-visual-icon"), displayName).toBeTruthy();
    }
    const all = screen.getByRole("button", { name: "All visuals" });
    fireEvent.click(all);
    const time = within(screen.getByRole("region", { name: "Over time" }));
    fireEvent.click(time.getByRole("button", { name: "Line chart" }));
    expect(Object.values(dash.document.widgets).map((w) => w.type)).toContain("line-chart");
    expect(all.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(all);
  });

  it("closes the dropdown on Escape, a click elsewhere, when focus leaves and after a drag", () => {
    setup({});
    open("Insert");
    const all = screen.getByRole("button", { name: "All visuals" });
    const popup = () => document.querySelector(".tauler-ribbon-popup");
    const show = () => {
      if (!popup()) fireEvent.click(all);
      const tile = popup()?.querySelector("button");
      if (!tile) throw new Error("no popup");
      return tile;
    };
    fireEvent.keyDown(show(), { key: "Escape" });
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(all);
    fireEvent.pointerDown(show());
    expect(popup()).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(popup()).toBeNull();
    fireEvent.blur(show(), { relatedTarget: document.body });
    expect(popup()).toBeNull();
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(show(), { dataTransfer });
    // Removed during the drag, it would end there.
    expect(popup()).toBeTruthy();
    expect(dataTransfer.setData).toHaveBeenCalled();
    fireEvent.dragEnd(show());
    expect(popup()).toBeNull();
  });

  it("pushes down what a visual is dropped on, in one undo step", () => {
    width(1200);
    const dash = setup({});
    const target = screen.getByRole("region", { name: "Total" });
    const at = () => Object.fromEntries(dash.document.layout.items.map((i) => [i.widgetId, i.y]));
    const drop = createEvent.drop(target, { dataTransfer: { getData: () => "text" } });
    // jsdom's drag events have no coordinates.
    fireEvent(target, Object.assign(drop, { clientX: 0, clientY: 0 }));
    expect(at()["text-1"]).toBe(0);
    expect(at().total).toBeGreaterThan(0);
    act(() => void dash.undo());
    expect(at()).toEqual({ total: 0 });
  });

  it("changes type, text and fields on the tab of the selected visual", async () => {
    const dash = setup({});
    expect(screen.queryByRole("tab", { name: "Visual" })).toBeNull();
    await screen.findByText("250");
    select("Total");
    open("Visual");
    const total = () => dash.document.widgets.total;
    click("KPI");
    const basics = within(screen.getByRole("region", { name: "Basics" }));
    expect(basics.getByRole("button", { name: "KPI card" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(basics.getByRole("button", { name: "Gauge" }));
    expect(total()).toMatchObject({ type: "gauge", encoding: { value: { field: "revenue" } } });

    const title = ribbon().getByLabelText("Title");
    fireEvent.change(title, { target: { value: "Goal" } });
    fireEvent.blur(title);
    const description = ribbon().getByLabelText("Description");
    fireEvent.change(description, { target: { value: "This year" } });
    fireEvent.blur(description);
    expect(total()).toMatchObject({ title: "Goal", description: "This year" });
    fireEvent.change(ribbon().getByLabelText("Value"), { target: { value: "month" } });
    expect(total()?.encoding?.value?.field).toBe("month");

    act(() => void dash.execute({ type: "widget.remove", payload: { id: "total" } }));
    expect(screen.queryByRole("tab", { name: "Visual" })).toBeNull();
  });

  it("applies a theme's colours, keeps the rest and goes back to the default", () => {
    const dash = setup({});
    act(() => void dash.execute({ type: "theme.update", payload: { fontFamily: "Georgia" } }));
    open("Design");
    const pressed = (name: string) =>
      screen.getByRole("button", { name }).getAttribute("aria-pressed");
    expect(pressed("Default theme")).toBe("true");
    click("Night theme");
    expect(dash.document.theme).toEqual({ ...themePresets.Night, fontFamily: "Georgia" });
    expect([pressed("Default theme"), pressed("Night theme")]).toEqual(["false", "true"]);
    click("Default theme");
    expect(dash.document.theme).toEqual({ mode: "light", fontFamily: "Georgia" });
    act(() => void dash.undo());
    expect(pressed("Night theme")).toBe("true");
  });

  it("has themes that can be read", () => {
    const luminance = (hex: string) => {
      const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
        const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) => {
      const [dark = 0, light = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
      return (light + 0.05) / (dark + 0.05);
    };
    for (const [name, t] of Object.entries(themePresets)) {
      for (const text of [t.text, t.mutedText])
        for (const on of [t.surface, t.background])
          expect(contrast(text, on), `${name}: ${text} on ${on}`).toBeGreaterThan(4.5);
      for (const color of t.palette)
        expect(contrast(color, t.surface), `${name}: ${color}`).toBeGreaterThan(3);
    }
  });

  it("opens the side panels from the ribbon, without a second list of visuals", () => {
    width(1400);
    setup({});
    expect([dataPanel(), inspector()]).toEqual([null, null]);
    click("Data panel");
    click("Settings panel");
    expect(dataPanel()).toBeTruthy();
    expect(inspector()).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bar chart" })).toBeNull();
    click("Data panel");
    expect([dataPanel(), !!inspector()]).toEqual([null, true]);
    select("Total");
    open("Visual");
    click("All settings");
    expect(inspector()).toBeNull();
  });

  it("shows one floating panel at a time in a narrow editor, and none over opened data", async () => {
    width(700);
    const onDatasetOpen = vi.fn();
    setup({ panels: true, onDatasetOpen });
    expect([dataPanel(), inspector()]).toEqual([null, null]);
    click("Settings panel");
    click("Data panel");
    expect([!!dataPanel(), inspector()]).toEqual([true, null]);
    fireEvent.click(screen.getByRole("button", { name: /^sales/ }));
    expect(await screen.findByRole("region", { name: "Dataset sales" })).toBeTruthy();
    expect(dataPanel()).toBeNull();
    expect(onDatasetOpen).toHaveBeenCalledWith("sales");
  });

  it("keeps the panels without a ribbon, and the visuals where only a panel has them", () => {
    width(700);
    setup({ ribbon: false });
    expect([!!dataPanel(), !!inspector()]).toEqual([true, true]);
    expect(screen.getByRole("button", { name: "Bar chart" })).toBeTruthy();
    cleanup();
    setup({ ribbon: defaultRibbonTabs.filter((t) => t.key !== "insert") });
    click("Data panel");
    expect(screen.getByRole("button", { name: "Bar chart" })).toBeTruthy();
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
    for (const type of ["sankey", "sunburst"]) {
      fireEvent.change(screen.getByLabelText("Visual type"), { target: { value: type } });
      expect(dash.document.widgets.total?.type).toBe(type);
      expect(screen.getByLabelText("Set variable")).toBeTruthy();
    }
  });

  it("shows a field's label in the list, the wells and the visual it is bound to", async () => {
    const dash = setup();
    act(() => {
      const fieldInfo = { revenue: { label: "Net sales" } };
      dash.execute({ type: "dataset.update", payload: { id: "sales", changes: { fieldInfo } } });
    });
    fireEvent.click(screen.getByRole("button", { name: /^sales/ }));
    const list = await screen.findByRole("list", { name: "Fields of sales" });
    expect(within(list).getByText("Net sales").title).toMatch(/^revenue\n/);
    expect(within(list).getByText("region")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Bar chart" }));
    const y = await screen.findByLabelText<HTMLSelectElement>("Y-axis");
    expect([y.value, y.selectedOptions[0]?.text]).toEqual(["revenue", "Net sales · integer"]);
    const added = () => Object.values(dash.document.widgets).find((w) => w.type === "bar-chart");
    expect(added()).toMatchObject({
      title: "Net sales by region",
      encoding: { y: { field: "revenue", title: "Net sales" } },
    });
    fireEvent.change(y, { target: { value: "month" } });
    // Dates cannot be added up, so they are counted.
    expect(added()?.encoding?.y).toEqual({ field: "month", aggregate: "countDistinct" });
    expect(added()?.title).toBe("Distinct month by region");
    fireEvent.change(y, { target: { value: "revenue" } });
    fireEvent.change(screen.getByLabelText("Y-axis: summarise by"), { target: { value: "avg" } });
    expect(added()?.encoding?.y).toEqual({
      field: "revenue",
      aggregate: "avg",
      title: "Average Net sales",
    });
    fireEvent.change(screen.getByLabelText("Y-axis: summarise by"), { target: { value: "sum" } });
    expect(added()?.encoding?.y).toEqual({ field: "revenue", title: "Net sales" });
  });

  it("groups dates by a period, and drops the period with the dates", async () => {
    const dash = setup();
    await screen.findByText("250");
    fireEvent.click(screen.getByRole("button", { name: "Bar chart" }));
    const x = () => Object.values(dash.document.widgets).find((w) => w.type === "bar-chart");
    fireEvent.change(await screen.findByLabelText("X-axis"), { target: { value: "month" } });
    fireEvent.change(screen.getByLabelText("X-axis: group dates by"), {
      target: { value: "quarter" },
    });
    expect(x()?.encoding?.x).toEqual({ field: "month", timeUnit: "quarter" });
    expect(x()?.title).toBe("Revenue by month (quarter)");
    fireEvent.change(screen.getByLabelText("X-axis"), { target: { value: "region" } });
    expect(x()?.encoding?.x).toEqual({ field: "region" });
    expect(screen.queryByLabelText("X-axis: group dates by")).toBeNull();
  });

  it("filters the other visuals by a click, in one step", async () => {
    const dash = setup();
    await screen.findByText("250");
    act(() => {
      dash.execute({
        type: "dataset.add",
        payload: { id: "detail", source: "mem", query: { table: "sales" } },
      });
      dash.execute({
        type: "widget.add",
        payload: { id: "rows", type: "table", dataset: "detail" },
      });
    });
    await waitFor(() => expect(screen.getAllByText("north").length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Bar chart" }));
    const { revision } = dash;
    const filter = await screen.findByRole("button", { name: "Filter other visuals" });
    expect(filter.matches(":disabled")).toBe(false);
    fireEvent.click(filter);
    expect(dash.revision).toBe(revision + 1);
    expect(dash.document.variables).toEqual({ region: { type: "string", multiple: true } });
    for (const id of ["sales", "detail"])
      expect(dash.document.datasets[id]?.transforms).toMatchObject([
        { type: "filter", field: "region", operator: "in" },
      ]);
    expect(screen.getByLabelText<HTMLSelectElement>("Set variable").value).toBe("region");
  });

  it("does not offer to filter others by a field only this visual has", async () => {
    const dash = createDashboard({ title: "One" });
    dash.transaction([
      { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
      { type: "dataset.add", payload: { id: "sales", source: "mem", query: { table: "sales" } } },
    ]);
    const provider = createDataEngine({
      adapters: [memoryAdapter],
      connections: () => ({ tables: { sales: rows } }),
    });
    render(<DashboardEditor dashboard={dash} provider={provider} panels />);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    const filter = await screen.findByRole("button", { name: "Filter other visuals" });
    expect(filter.matches(":disabled")).toBe(true);
    expect(screen.getByText(/No other visual or dataset/)).toBeTruthy();
  });

  it("starts a date variable at a relative period, and sets both ends on click", async () => {
    const dash = setup();
    await screen.findByText("250");
    act(() => {
      for (const id of ["from", "to"])
        dash.execute({ type: "variable.add", payload: { id, type: "date" } });
    });
    const start = screen.getByLabelText<HTMLSelectElement>("Default of from");
    fireEvent.change(start, { target: { value: "start last-month" } });
    expect(dash.document.variables?.from?.default).toEqual({
      $period: "last-month",
      bound: "start",
    });
    expect(start.value).toBe("start last-month");
    fireEvent.change(start, { target: { value: "" } });
    expect(dash.document.variables?.from).toEqual({ type: "date" });

    fireEvent.click(screen.getByRole("button", { name: "Bar chart" }));
    fireEvent.change(await screen.findByLabelText("Set variable"), { target: { value: "from" } });
    fireEvent.change(screen.getByLabelText("Set end variable"), { target: { value: "to" } });
    const click = () =>
      Object.values(dash.document.widgets).find((w) => w.type === "bar-chart")?.interactions?.click;
    expect(click()).toMatchObject({ variable: "from", endVariable: "to" });
    fireEvent.change(screen.getByLabelText("Set end variable"), { target: { value: "" } });
    expect(click()).not.toHaveProperty("endVariable");
  });

  it("offers only categories, not measures, for a chart's click filter", async () => {
    const dash = setup();
    await screen.findByText("250");
    act(() => {
      dash.execute({ type: "variable.add", payload: { id: "region", type: "string" } });
    });
    fireEvent.click(screen.getByRole("button", { name: "Heatmap" }));
    fireEvent.change(await screen.findByLabelText("Set variable"), { target: { value: "region" } });
    const from = await screen.findByLabelText<HTMLSelectElement>("From");
    expect([...from.options].map((o) => o.text)).toEqual(["rows", "columns"]);
  });
});
