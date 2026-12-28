// @vitest-environment jsdom
import { createDashboard } from "@tauler/core";
import { createDataEngine, type DatasetProvider, fromRows, memoryAdapter } from "@tauler/data";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  cartesianOption,
  DashboardViewer,
  formatNumber,
  pieOption,
  resolveTheme,
  useDashboardDocument,
} from "./index.js";

beforeAll(async () => {
  // The first chart loads ECharts, which can take seconds: not on the time limit of some test.
  await import("./echartsRuntime.js");
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}, 60_000);
afterEach(cleanup);

const rows = [
  { month: "2026-01-01", revenue: 100, region: "north" },
  { month: "2026-02-01", revenue: 150, region: "north" },
  { month: "2026-02-01", revenue: 50, region: "south" },
];

function setup() {
  const dash = createDashboard({ title: "Test" });
  const res = dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "dataset.add", payload: { id: "sales", source: "mem", query: { table: "sales" } } },
    {
      type: "widget.add",
      payload: {
        id: "total",
        type: "kpi",
        title: "Total revenue",
        dataset: "sales",
        encoding: { value: { field: "revenue" } },
      },
    },
    { type: "widget.add", payload: { id: "rows", type: "table", title: "Rows", dataset: "sales" } },
    {
      type: "widget.add",
      payload: { id: "note", type: "text", options: { content: "<b>not html</b>" } },
    },
  ]);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  const provider = createDataEngine({
    adapters: [memoryAdapter],
    connections: () => ({ tables: { sales: rows } }),
  });
  return { dash, provider };
}

function Live({ dash, provider }: ReturnType<typeof setup>) {
  return <DashboardViewer document={useDashboardDocument(dash)} provider={provider} />;
}

describe("DashboardViewer", () => {
  it("renders KPI, table and text from a memory source", async () => {
    const { dash, provider } = setup();
    render(<DashboardViewer document={dash.document} provider={provider} />);
    expect(await screen.findByText("300")).toBeTruthy();
    expect(screen.getByText("sum of revenue")).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(4);
    expect(screen.getByText("<b>not html</b>").tagName).toBe("P");
  });

  it("reflects SDK commands live and reports invalid fields with alternatives", async () => {
    const setupResult = setup();
    const { container } = render(<Live {...setupResult} />);
    await screen.findByText("300");
    act(() => {
      setupResult.dash.execute({
        type: "widget.update",
        payload: { id: "total", changes: { options: { aggregate: "max" } } },
      });
    });
    await waitFor(() =>
      expect(container.querySelector(".tauler-kpi-value")?.textContent).toBe("150"),
    );
    act(() => {
      setupResult.dash.execute({
        type: "widget.setEncoding",
        payload: { id: "total", channel: "value", value: { field: "revnue" } },
      });
    });
    expect(await screen.findByText(/INVALID_FIELD_REFERENCE/)).toBeTruthy();
    expect(screen.getByText(/Available: month, revenue, region/)).toBeTruthy();
  });

  it("isolates a failing dataset to its widgets", async () => {
    const { dash } = setup();
    const failing: DatasetProvider = {
      runDataset: async () => ({
        ok: false,
        errors: [
          { code: "QUERY_FAILED", message: "boom", path: "/datasets/sales", severity: "error" },
        ],
      }),
    };
    render(<DashboardViewer document={dash.document} provider={failing} />);
    expect(await screen.findAllByText("Data unavailable")).toHaveLength(2);
    expect(screen.getByText("<b>not html</b>")).toBeTruthy();
  });

  it("does not refetch when only layout changes, and ignores stale results", async () => {
    const { dash } = setup();
    let calls = 0;
    const provider: DatasetProvider = {
      runDataset: async () => {
        calls++;
        return { ok: true, frame: fromRows(rows), truncated: false };
      },
    };
    const view = render(<DashboardViewer document={dash.document} provider={provider} />);
    await screen.findByText("300");
    dash.execute({ type: "layout.move", payload: { widgetId: "note", x: 6, y: 6 } });
    view.rerender(<DashboardViewer document={dash.document} provider={provider} />);
    await screen.findByText("300");
    expect(calls).toBe(1);
  });

  it("applies widget style, theme variables and conditional KPI colours", async () => {
    const { dash, provider } = setup();
    const res = dash.transaction([
      {
        type: "widget.update",
        payload: {
          id: "total",
          changes: {
            style: { background: "#fafafa", border: { radius: 12 }, title: { show: false } },
            options: { conditionalColors: [{ operator: "gt", value: 200, color: "#00aa00" }] },
          },
        },
      },
      { type: "theme.update", payload: { background: "#eeeeee" } },
    ]);
    expect(res.ok).toBe(true);
    const { container } = render(<DashboardViewer document={dash.document} provider={provider} />);
    const value = await screen.findByText("300");
    expect(value.style.color).toBe("rgb(0, 170, 0)");
    const section = container.querySelector<HTMLElement>('[data-widget-id="total"]');
    expect(section?.style.background).toContain("rgb(250, 250, 250)");
    expect(section?.style.borderRadius).toBe("12px");
    expect(section?.querySelector("h2")).toBeNull();
    expect(
      container
        .querySelector<HTMLElement>(".tauler-dashboard")
        ?.style.getPropertyValue("--tauler-bg"),
    ).toBe("#eeeeee");
  });

  it("renders a line chart as SVG", async () => {
    const { dash, provider } = setup();
    dash.execute({
      type: "widget.add",
      payload: {
        id: "trend",
        type: "line-chart",
        dataset: "sales",
        encoding: { x: { field: "month" }, y: { field: "revenue" } },
      },
    });
    const { container } = render(<DashboardViewer document={dash.document} provider={provider} />);
    // ECharts is imported on first use and draws after the data arrives: wait for the SVG itself.
    // A cold import (module transform on a slow CI runner) can take seconds.
    await waitFor(
      () =>
        expect(container.querySelector('[data-widget-id="trend"] .tauler-chart svg')).toBeTruthy(),
      { timeout: 10_000 },
    );
  }, 15_000);
});

describe("chart option builder", () => {
  const frame = fromRows(rows);
  const light = resolveTheme(undefined, false);

  it("uses a time axis for temporal x and one series per series value", () => {
    const option = cartesianOption(
      "line",
      {
        type: "line-chart",
        encoding: { x: { field: "month" }, y: { field: "revenue" }, series: { field: "region" } },
      },
      frame,
      light,
    );
    expect(option.xAxis).toMatchObject({ type: "time" });
    expect((option.series as { name: string }[]).map((s) => s.name)).toEqual(["north", "south"]);
  });

  it("sums duplicate categories and swaps axes for horizontal bars", () => {
    const option = cartesianOption(
      "bar",
      {
        type: "bar-chart",
        encoding: { x: { field: "month", type: "nominal" }, y: { field: "revenue" } },
        options: { bars: { horizontal: true } },
      },
      frame,
      light,
    );
    expect(option.yAxis).toMatchObject({ type: "category", data: ["2026-01-01", "2026-02-01"] });
    expect((option.series as { data: unknown[] }[])[0]?.data).toEqual([100, 200]);
  });

  it("applies axis, legend, label and series-colour formatting", () => {
    const option = cartesianOption(
      "line",
      {
        type: "line-chart",
        encoding: { x: { field: "month" }, y: { field: "revenue" }, series: { field: "region" } },
        options: {
          legend: { position: "bottom" },
          yAxis: { min: 0, title: "€" },
          dataLabels: { show: true },
          seriesColors: { south: "#ff0000" },
          line: { width: 4 },
        },
      },
      frame,
      light,
    ) as {
      legend: Record<string, unknown>;
      yAxis: Record<string, unknown>;
      series: {
        name: string;
        itemStyle: { color: string };
        label: { show: boolean };
        lineStyle: { width: number };
      }[];
    };
    expect(option.legend).toMatchObject({ show: true, bottom: 0 });
    expect(option.yAxis).toMatchObject({ min: 0, name: "€" });
    const south = option.series.find((s) => s.name === "south");
    expect(south?.itemStyle.color).toBe("#ff0000");
    expect(south?.label.show).toBe(true);
    expect(south?.lineStyle.width).toBe(4);
  });

  it("builds pie slices summed per category with theme palette", () => {
    const palette = { ...light, palette: ["#000001", "#000002"] };
    const option = pieOption(
      {
        type: "pie-chart",
        encoding: { category: { field: "region" }, value: { field: "revenue" } },
        options: { slices: { donut: true, sort: "asc" } },
      },
      frame,
      palette,
    ) as {
      series: {
        radius: string[];
        data: { name: string; value: number; itemStyle: { color: string } }[];
      }[];
    };
    expect(option.series[0]?.radius[0]).toBe("50%");
    expect(option.series[0]?.data).toEqual([
      { name: "south", value: 50, itemStyle: { color: "#000002" } },
      { name: "north", value: 250, itemStyle: { color: "#000001" } },
    ]);
  });

  it("formats KPIs", () => {
    expect(formatNumber(0.256, { style: "percent", decimals: 1 })).toMatch(/25[.,]6/);
    expect(formatNumber(null, {})).toBe("—");
  });
});
