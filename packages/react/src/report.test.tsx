// @vitest-environment jsdom
import { createDashboard } from "@tauler/core";
import { createDataEngine, type DatasetProvider, memoryAdapter } from "@tauler/data";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  currentVariables,
  DashboardViewer,
  gaugeOption,
  niceMax,
  resolveTheme,
  toggledValue,
} from "./index.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const rows = [
  { region: "north", revenue: 100 },
  { region: "south", revenue: 50 },
  { region: "north", revenue: 25 },
];

function report(multiple = false) {
  const dash = createDashboard({ title: "Report" });
  const res = dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "variable.add", payload: { id: "region", type: "string", multiple } },
    { type: "dataset.add", payload: { id: "regions", source: "mem", query: { table: "sales" } } },
    {
      type: "dataset.add",
      payload: {
        id: "sales",
        source: "mem",
        query: { table: "sales" },
        transforms: [
          {
            type: "filter",
            field: "region",
            operator: multiple ? "in" : "eq",
            value: { $var: "region" },
          },
        ],
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "pick",
        type: "slicer",
        title: "Region",
        dataset: "regions",
        encoding: { field: { field: "region" } },
        options: { variable: "region" },
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "total",
        type: "kpi",
        dataset: "sales",
        encoding: { value: { field: "revenue" } },
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "rows",
        type: "table",
        title: "Rows",
        dataset: "regions",
        interactions: { click: { variable: "region", channel: "region" } },
        options: { colorScales: { revenue: { min: "#ffffff", max: "#000000" } } },
      },
    },
  ]);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  let runs = 0;
  const engine = createDataEngine({
    adapters: [memoryAdapter],
    connections: () => ({ tables: { sales: rows } }),
  });
  const provider: DatasetProvider = {
    runDataset(doc, id, opts) {
      runs++;
      return engine.runDataset(doc, id, opts);
    },
  };
  return { dash, provider, runs: () => runs };
}

const total = () => screen.getByText(/sum of revenue/).previousElementSibling?.textContent;

describe("report variables", () => {
  it("filters through a slicer and reruns only the datasets that use the variable", async () => {
    const { dash, provider, runs } = report();
    render(<DashboardViewer document={dash.document} provider={provider} />);
    await waitFor(() => expect(total()).toBe("175"));
    const before = runs();
    fireEvent.click(await screen.findByRole("button", { name: "south" }));
    await waitFor(() => expect(total()).toBe("50"));
    expect(runs() - before).toBe(1);
    expect(screen.getByRole("button", { name: "south" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    await waitFor(() => expect(total()).toBe("175"));
  });

  it("sets the variable from a table row click, toggling multi-value selections", async () => {
    const changes: unknown[] = [];
    const { dash, provider } = report(true);
    render(
      <DashboardViewer
        document={dash.document}
        provider={provider}
        onVariablesChange={(v) => changes.push(v)}
      />,
    );
    const cell = (await screen.findAllByRole("cell", { name: "south" }))[0];
    if (!cell) throw new Error("no row");
    fireEvent.click(cell);
    await waitFor(() => expect(total()).toBe("50"));
    expect(cell.closest("tr")?.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(cell);
    await waitFor(() => expect(total()).toBe("175"));
    expect(changes).toEqual([{ region: ["south"] }, { region: [] }]);
  });

  it("shades table cells with a colour scale", async () => {
    const { dash, provider } = report();
    render(<DashboardViewer document={dash.document} provider={provider} />);
    const top = await screen.findByRole("cell", { name: "100" });
    // jsdom normalises colours to rgb().
    expect(top.style.background).toBe("rgb(0, 0, 0)");
    expect(screen.getByRole("cell", { name: "25" }).style.background).toBe("rgb(255, 255, 255)");
  });

  it("ignores invalid runtime values and normalises unset multi-value variables", () => {
    const { dash } = report(true);
    expect(currentVariables(dash.document, { region: "not-a-list" })).toEqual({ region: [] });
    expect(toggledValue(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggledValue("a", "a", false)).toBeNull();
  });
});

describe("pages", () => {
  it("shows one page at a time and only runs that page's datasets", async () => {
    const { dash, provider, runs } = report();
    dash.transaction([
      { type: "page.add", payload: { id: "main", title: "Main" } },
      { type: "page.add", payload: { id: "detail", title: "Detail" } },
      { type: "layout.move", payload: { widgetId: "total", x: 0, y: 0, page: "detail" } },
    ]);
    render(<DashboardViewer document={dash.document} provider={provider} />);
    await screen.findByRole("table");
    expect(screen.queryByText(/sum of revenue/)).toBeNull();
    expect(runs()).toBe(1); // "regions" only: the KPI's "sales" is on the other page.
    fireEvent.click(screen.getByRole("tab", { name: "Detail" }));
    await waitFor(() => expect(total()).toBe("175"));
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("gauge", () => {
  it("rounds the dial up and draws the target", () => {
    expect([niceMax(73), niceMax(120), niceMax(0)]).toEqual([100, 200, 100]);
    const option = gaugeOption(
      { type: "gauge", encoding: { value: { field: "v" } }, options: { target: 90 } },
      {
        fields: [{ name: "v", type: "number", nullable: false }],
        columns: { v: [30, 40] },
        rowCount: 2,
      },
      resolveTheme(undefined, false),
    ) as { series: { max: number; data: { value: number }[] }[] };
    expect(option.series.map((s) => [s.max, s.data[0]?.value])).toEqual([
      [100, 70],
      [100, 90],
    ]);
  });
});
