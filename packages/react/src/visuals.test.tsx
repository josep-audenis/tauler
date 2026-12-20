// @vitest-environment jsdom
import { builtinWidgets, createDashboard, validateWidgetConfig } from "@tauler/core";
import { createDataEngine, type DataFrame, fromRows, memoryAdapter } from "@tauler/data";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  cartesianOption,
  comboOption,
  DashboardViewer,
  DIMMED,
  pieOption,
  pivot,
  relativeRange,
  resolveTheme,
} from "./index.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const sales = [
  { day: "2026-01-05", region: "north", product: "a", revenue: 100, units: 1 },
  { day: "2026-01-20", region: "south", product: "a", revenue: 50, units: 2 },
  { day: "2026-02-03", region: "north", product: "b", revenue: 30, units: 3 },
  { day: "2026-02-28", region: "south", product: "b", revenue: 20, units: 4 },
];
const frame: DataFrame = fromRows(sales);
const light = resolveTheme(undefined, false);
const select = (channel: string, ...texts: string[]) => ({
  channel,
  isSelected: (t: string) => texts.includes(t),
});

describe("new widget types", () => {
  it("are registered and validate their options", () => {
    for (const type of ["area-chart", "combo-chart", "matrix"])
      expect(builtinWidgets.has(type)).toBe(true);
    const bad = validateWidgetConfig(
      "m",
      {
        type: "matrix",
        dataset: "d",
        encoding: { rows: { field: "region" } },
        options: { totals: "yes" },
      },
      builtinWidgets,
    );
    expect(bad.map((i) => i.code)).toEqual(["MISSING_CHANNEL", "INVALID_OPTION"]);
  });
});

describe("visual defaults", () => {
  const encoding = { x: { field: "day" }, y: { field: "revenue" } };
  it("uses animated defaults while preserving explicit document formatting", () => {
    const widget = { type: "line-chart", encoding };
    expect(cartesianOption("line", widget, frame, light)).toMatchObject({
      animation: true,
      tooltip: { confine: true },
      series: [{ showSymbol: true, emphasis: { focus: "series" } }],
    });
    expect(
      cartesianOption(
        "area",
        {
          ...widget,
          options: {
            line: { smooth: false, opacity: 0, markers: "never" },
            tooltip: false,
            seriesColors: { revenue: "#123456" },
          },
        },
        frame,
        light,
      ),
    ).toMatchObject({
      tooltip: { show: false },
      series: [
        {
          smooth: false,
          showSymbol: false,
          areaStyle: { opacity: 0 },
          lineStyle: { color: "#123456" },
        },
      ],
    });
    expect(
      cartesianOption(
        "bar",
        { type: "bar-chart", encoding, options: { bars: { radius: 0 } } },
        frame,
        light,
      ),
    ).toMatchObject({
      series: [{ itemStyle: { borderRadius: 0 } }],
    });
  });
});

describe("area and combo charts", () => {
  it("fills areas by default and stacks on request", () => {
    const option = cartesianOption(
      "area",
      {
        type: "area-chart",
        encoding: { x: { field: "day" }, y: { field: "revenue" }, series: { field: "region" } },
        options: { line: { stacked: true } },
      },
      frame,
      light,
    ) as { series: { type: string; stack?: string; areaStyle?: { opacity: number } }[] };
    expect(option.series).toHaveLength(2);
    for (const s of option.series)
      expect(s).toMatchObject({ type: "line", stack: "total", areaStyle: { opacity: 0.35 } });
  });

  it("draws columns and a line on a second axis, summed per category", () => {
    const option = comboOption(
      {
        type: "combo-chart",
        encoding: { x: { field: "region" }, y: { field: "revenue" }, y2: { field: "units" } },
      },
      frame,
      light,
    ) as { yAxis: unknown[]; series: { type: string; data: unknown[]; yAxisIndex?: number }[] };
    expect(option.yAxis).toHaveLength(2);
    expect(option.series[0]).toMatchObject({ type: "bar", data: [130, 70] });
    expect(option.series[1]).toMatchObject({ type: "line", data: [4, 6], yAxisIndex: 1 });

    const shared = comboOption(
      {
        type: "combo-chart",
        encoding: { x: { field: "region" }, y: { field: "revenue" }, y2: { field: "units" } },
        options: { combo: { secondaryAxis: false } },
      },
      frame,
      light,
    ) as { yAxis: unknown[]; series: { yAxisIndex?: number }[] };
    expect([shared.yAxis.length, shared.series[1]?.yAxisIndex]).toEqual([1, 0]);
  });
});

describe("selection highlighting", () => {
  const bar = {
    type: "bar-chart",
    encoding: { x: { field: "region" }, y: { field: "revenue" } },
  };

  it("dims the categories that are not selected", () => {
    const option = cartesianOption("bar", bar, frame, light, select("x", "south")) as {
      series: { data: unknown[] }[];
    };
    expect(option.series[0]?.data).toEqual([{ value: 130, itemStyle: { opacity: DIMMED } }, 70]);
    const none = cartesianOption("bar", bar, frame, light) as { series: { data: unknown[] }[] };
    expect(none.series[0]?.data).toEqual([130, 70]);
  });

  it("dims pie slices and whole series", () => {
    const pie = pieOption(
      {
        type: "pie-chart",
        encoding: { category: { field: "region" }, value: { field: "revenue" } },
      },
      frame,
      light,
      select("category", "north"),
    ) as { series: { data: { name: string; itemStyle: { opacity?: number } }[] }[] };
    expect(pie.series[0]?.data.map((d) => d.itemStyle.opacity)).toEqual([undefined, DIMMED]);

    const line = cartesianOption(
      "line",
      {
        type: "line-chart",
        encoding: { x: { field: "day" }, y: { field: "revenue" }, series: { field: "region" } },
      },
      frame,
      light,
      select("series", "north"),
    ) as { series: { name: string; lineStyle: { opacity?: number } }[] };
    expect(line.series.map((s) => [s.name, s.lineStyle.opacity])).toEqual([
      ["north", undefined],
      ["south", DIMMED],
    ]);
  });
});

describe("matrix", () => {
  it("pivots with totals over the raw values", () => {
    const p = pivot(frame, "region", "product", "revenue", "avg");
    expect(p.rows).toEqual(["north", "south"]);
    expect(p.columns).toEqual(["a", "b"]);
    expect(p.cell("north", "b")).toBe(30);
    expect(p.rowTotal("north")).toBe(65); // avg of 100 and 30, not of the cells
    expect(p.columnTotal("a")).toBe(75);
    expect(p.total).toBe(50);
    expect(pivot(frame, "region", undefined, "revenue").columns).toEqual([null]);
  });
});

function report() {
  const dash = createDashboard({ title: "Visuals" });
  const res = dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "variable.add", payload: { id: "from", type: "date" } },
    { type: "variable.add", payload: { id: "to", type: "date" } },
    { type: "variable.add", payload: { id: "region", type: "string" } },
    {
      type: "dataset.add",
      payload: {
        id: "sales",
        source: "mem",
        query: { table: "sales" },
        transforms: [
          { type: "filter", field: "day", operator: "gte", value: { $var: "from" } },
          { type: "filter", field: "day", operator: "lte", value: { $var: "to" } },
        ],
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "period",
        type: "slicer",
        title: "Period",
        options: { style: "date-range", variable: "from", endVariable: "to" },
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "pivot",
        type: "matrix",
        title: "By region",
        dataset: "sales",
        encoding: {
          rows: { field: "region" },
          columns: { field: "product" },
          values: { field: "revenue" },
        },
        interactions: { click: { variable: "region", channel: "rows" } },
      },
    },
  ]);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  const engine = createDataEngine({
    adapters: [memoryAdapter],
    connections: () => ({ tables: { sales } }),
  });
  return { dash, provider: engine };
}

describe("matrix and date-range slicer in a report", () => {
  it("renders the pivot with totals and filters it by a date range", async () => {
    const { dash, provider } = report();
    render(<DashboardViewer document={dash.document} provider={provider} />);
    await screen.findByRole("table");
    // The table is replaced while the dataset reruns: look it up each time.
    const totalRow = () =>
      within(screen.getByRole("table")).getAllByRole("row").at(-1)?.textContent;
    await waitFor(() => expect(totalRow()).toBe("Total15050200"));

    fireEvent.change(screen.getByLabelText("Period: from"), { target: { value: "2026-02-01" } });
    await waitFor(() => expect(totalRow()).toBe("Total5050"));
    fireEvent.change(screen.getByLabelText("Period: to"), { target: { value: "2026-02-10" } });
    await waitFor(() => expect(totalRow()).toBe("Total3030"));
    fireEvent.change(screen.getByLabelText("Period: from"), { target: { value: "" } });
    await waitFor(() => expect(totalRow()).toBe("Total15030180"));
  });

  it("sets both ends from a date preset in one change", async () => {
    const { dash, provider } = report();
    const res = dash.transaction([
      {
        type: "widget.update",
        payload: {
          id: "period",
          changes: {
            options: { style: "date-range", variable: "from", endVariable: "to", presets: true },
          },
        },
      },
    ]);
    if (!res.ok) throw new Error(JSON.stringify(res.errors));
    const seen: Record<string, unknown>[] = [];
    render(
      <DashboardViewer
        document={dash.document}
        provider={provider}
        onVariablesChange={(values) => seen.push(values)}
      />,
    );
    fireEvent.change(await screen.findByLabelText("Period: period"), {
      target: { value: "month-to-date" },
    });
    const [from, to] = relativeRange("month-to-date");
    await waitFor(() => expect(seen.at(-1)).toMatchObject({ from, to }));
  });

  it("sets the click variable from a row header", async () => {
    const { dash, provider } = report();
    const seen: unknown[] = [];
    render(
      <DashboardViewer
        document={dash.document}
        provider={provider}
        onVariablesChange={(values) => seen.push(values.region)}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "south" }));
    await waitFor(() => expect(seen.at(-1)).toBe("south"));
    expect(
      screen.getByRole("button", { name: "south" }).closest("tr")?.getAttribute("aria-selected"),
    ).toBe("true");
  });
});
