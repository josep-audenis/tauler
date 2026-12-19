// @vitest-environment jsdom
import { builtinWidgets, createDashboard, validateWidgetConfig, type Widget } from "@tauler/core";
import { createDataEngine, fromRows, memoryAdapter } from "@tauler/data";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ChartClick } from "./EChart.js";
import { createChart } from "./echartsRuntime.js";
import {
  DashboardViewer,
  DIMMED,
  formatNumber,
  funnelOption,
  heatmapOption,
  radarOption,
  resolveTheme,
  treemapOption,
} from "./index.js";

/** Props of the last chart rendered: jsdom has no layout, so tests call its click handler. */
const chart: { option?: Record<string, unknown>; onClick?: ((p: ChartClick) => void) | undefined } =
  {};
vi.mock("./EChart.js", () => ({
  EChart: (props: typeof chart) => {
    Object.assign(chart, props);
    return <p>chart</p>;
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const light = resolveTheme({ mode: "light", labels: { empty: "(None)", true: "Yes" } }, false);

/** Numbers as the reader's locale writes them. */
const num = (v: number) => formatNumber(v);
const percent = (v: number) => formatNumber(v, { style: "percent", decimals: 1 });

/** The SVG ECharts draws for an option: proves the chart type is registered and labels appear. */
function draw(option: Record<string, unknown>): string {
  const drawn = createChart(null, undefined, {
    renderer: "svg",
    ssr: true,
    width: 600,
    height: 400,
  });
  drawn.setOption(option);
  const svg = drawn.renderToSVGString();
  drawn.dispose();
  return svg;
}

/** Render one widget over `rows` in the viewer, `empty` to filter every row out. */
function view(widget: Widget, rows: Record<string, unknown>[], empty = false, click?: string) {
  const transforms = empty ? [{ type: "limit", count: 0 }] : [];
  const dash = createDashboard();
  const res = dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "dataset.add", payload: { id: "d", source: "mem", query: { table: "t" }, transforms } },
    { type: "theme.update", payload: { labels: { true: "Yes" } } },
    { type: "variable.add", payload: { id: "picked", type: click ?? "string" } },
    { type: "widget.add", payload: { id: "w", ...widget, dataset: "d" } },
  ]);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  const provider = createDataEngine({
    adapters: [memoryAdapter],
    connections: () => ({ tables: { t: rows } }),
  });
  const picked: unknown[] = [];
  render(
    <DashboardViewer
      document={dash.document}
      provider={provider}
      onVariablesChange={(v) => picked.push(v.picked)}
    />,
  );
  return picked;
}

describe("funnel chart", () => {
  const funnel = {
    type: "funnel-chart",
    encoding: { category: { field: "stage" }, value: { field: "deals" } },
  };
  const build = (rows: Record<string, unknown>[], options = {}, selected?: string) =>
    funnelOption(
      { ...funnel, options },
      fromRows(rows),
      light,
      selected === undefined
        ? undefined
        : { channel: "category", isSelected: (t) => t === selected },
    ) as {
      tooltip: { valueFormatter: (v: unknown, i: number) => string };
      series: [
        {
          data: { name: string; value: unknown; itemStyle: { color: string; opacity?: number } }[];
          label: { formatter: (p: { dataIndex: number }) => string };
        },
      ];
    };
  const labels = (option: ReturnType<typeof build>) =>
    option.series[0].data.map((_, dataIndex) => option.series[0].label.formatter({ dataIndex }));
  const deals = [
    { stage: "Lead", deals: 50 },
    { stage: "Won", deals: 30 },
    { stage: "Lead", deals: 50 },
    { stage: "Paid", deals: 15 },
  ];

  it("validates its channels and options", () => {
    const bad = validateWidgetConfig(
      "f",
      { type: "funnel-chart", dataset: "d", options: { labels: { content: "html" } } },
      builtinWidgets,
    );
    expect(bad.map((i) => i.code)).toEqual([
      "MISSING_CHANNEL",
      "MISSING_CHANNEL",
      "INVALID_OPTION",
    ]);
  });

  it("keeps the data's stage order and labels what each stage keeps of the previous one", () => {
    const option = build(deals);
    expect(option.series[0].data.map((d) => [d.name, d.value])).toEqual([
      ["Lead", 100],
      ["Won", 30],
      ["Paid", 15],
    ]);
    expect(labels(option)).toEqual([
      `Lead: ${num(100)}`,
      `Won: ${num(30)} (${percent(0.3)})`,
      `Paid: ${num(15)} (${percent(0.5)})`,
    ]);
    expect(option.tooltip.valueFormatter(15, 2)).toBe(
      `${num(15)} · ${percent(0.5)} of previous · ${percent(0.15)} of first`,
    );
    expect(draw(option)).toContain(`Lead: ${num(100)}`);
  });

  it("offers one kind of label at a time", () => {
    const content = (c: string) => labels(build(deals, { labels: { content: c } }));
    expect(content("category")).toEqual(["Lead", "Won", "Paid"]);
    expect(content("value")).toEqual([num(100), num(30), num(15)]);
    expect(content("percent")).toEqual(["", percent(0.3), percent(0.5)]);
  });

  it("shows empty categories and stages without a number, with no made-up percentages", () => {
    const option = build([
      { stage: null, deals: 0 },
      { stage: true, deals: 10 },
      { stage: "Won", deals: null },
      { stage: "Paid", deals: 5 },
    ]);
    expect(labels(option)).toEqual([
      `(None): ${num(0)}`,
      `Yes: ${num(10)}`,
      "Won: —",
      `Paid: ${num(5)}`,
    ]);
    expect(draw(option)).toContain("Won: —");
  });

  it("colours stages and dims the ones not selected", () => {
    const option = build(deals, { seriesColors: { Won: "#ff0000" } }, "Won");
    expect(option.series[0].data.map((d) => d.itemStyle)).toEqual([
      { color: light.palette[0], opacity: DIMMED },
      { color: "#ff0000" },
      { color: light.palette[2], opacity: DIMMED },
    ]);
  });

  it("sets the raw value of a clicked stage, not its label, and dims the rest", async () => {
    const rows = [
      { stage: true, deals: 10 },
      { stage: false, deals: 5 },
    ];
    const picked = view(
      { ...funnel, interactions: { click: { variable: "picked", channel: "category" } } },
      rows,
      false,
      "boolean",
    );
    await screen.findByText("chart");
    act(() => chart.onClick?.({ name: "Yes" }));
    expect(picked.at(-1)).toBe(true);
    const { series } = chart.option as ReturnType<typeof build>;
    expect(series[0].data.map((d) => d.itemStyle.opacity)).toEqual([undefined, DIMMED]);
  });

  it("outlines labels in the theme's widget background", () => {
    const custom = resolveTheme({ mode: "light", surface: "#14213d", text: "#ffffff" }, false);
    const svg = draw(funnelOption(funnel, fromRows(deals), custom));
    expect(svg).toMatch(/fill="#ffffff"[^>]*stroke="#14213d"/);
    const clear = resolveTheme({ mode: "dark", surface: "transparent" }, true);
    expect(draw(funnelOption(funnel, fromRows(deals), clear))).toMatch(/stroke="#181b20"/);
  });

  it("says so when there is no data or a field is missing", async () => {
    view(funnel, deals, true);
    expect(await screen.findByText("No data")).toBeTruthy();
    cleanup();
    view({ ...funnel, encoding: { ...funnel.encoding, value: { field: "nope" } } }, deals);
    await waitFor(() => expect(document.body.textContent).toContain('"nope"'));
  });
});

describe("treemap", () => {
  const one = {
    type: "treemap",
    encoding: { category: { field: "family" }, value: { field: "revenue" } },
  };
  const two = { ...one, encoding: { ...one.encoding, detail: { field: "product" } } };
  const rows = [
    { family: "Office", product: "Basic", revenue: 30 },
    { family: "Tech", product: "Basic", revenue: 50 },
    { family: "Office", product: "Pro", revenue: 10 },
    { family: "Office", product: "Basic", revenue: 5 },
  ];
  interface Leaf {
    name: string;
    value: number;
    channels: Record<string, string>;
    itemStyle: { color: string; opacity?: number };
    label: { color: string; formatter: () => string };
  }
  const data = (option: Record<string, unknown>) =>
    (option.series as [{ data: (Leaf & { children?: Leaf[] })[] }])[0].data;

  it("validates its channels and options", () => {
    const bad = validateWidgetConfig(
      "t",
      { type: "treemap", dataset: "d", options: { labels: { content: "html" } } },
      builtinWidgets,
    );
    expect(bad.map((i) => i.code)).toEqual([
      "MISSING_CHANNEL",
      "MISSING_CHANNEL",
      "INVALID_OPTION",
    ]);
  });

  it("sums one level of categories", () => {
    const option = treemapOption(one, fromRows(rows), light);
    expect(data(option).map((d) => [d.name, d.value, d.label.formatter?.(), d.children])).toEqual([
      ["Office", 45, `Office\n${num(45)}`, undefined],
      ["Tech", 50, `Tech\n${num(50)}`, undefined],
    ]);
    expect(draw(option)).toContain("Office");
  });

  it("splits categories into details in the category's colour, keeping equal names apart", () => {
    const widget = { ...two, options: { seriesColors: { Tech: "#ffff00" } } };
    const option = treemapOption(widget, fromRows(rows), light);
    const [office, tech] = data(option);
    expect(office?.children?.map((d) => [d.name, d.value, d.itemStyle.color])).toEqual([
      ["Office › Basic", 35, light.palette[0]],
      ["Office › Pro", 10, light.palette[0]],
    ]);
    expect(tech?.children?.map((d) => [d.name, d.value, d.itemStyle.color])).toEqual([
      ["Tech › Basic", 50, "#ffff00"],
    ]);
    const svg = draw(option);
    for (const text of ["Office", "Tech", "Basic", "Pro"]) expect(svg).toContain(`>${text}<`);
  });

  it("writes labels in a colour readable on short hex colours", () => {
    const palette = { ...light, palette: ["#00f", "#ff0"] };
    const option = treemapOption(one, fromRows(rows), palette);
    expect(data(option).map((d) => d.label)).toMatchObject([
      { color: "#ffffff" },
      { color: "#1d2026" },
    ]);
  });

  it("labels empty categories and leaves out what has no area", () => {
    const option = treemapOption(
      two,
      fromRows([
        { family: null, product: true, revenue: 5 },
        { family: null, product: "Refund", revenue: -5 },
        { family: "None", product: "Nothing", revenue: null },
      ]),
      light,
    );
    expect(data(option).map((d) => [d.name, d.children?.map((c) => c.label.formatter())])).toEqual([
      ["(None)", [`Yes\n${num(5)}`]],
    ]);
    expect(draw(option)).toContain("(None)");
  });

  it("dims and sets either level on click", async () => {
    for (const [channel, value, opacities, faded] of [
      ["category", "Office", [undefined, undefined, DIMMED], "#f6d7c4"],
      ["detail", "Basic", [undefined, DIMMED, undefined], "#c4d4f3"],
    ] as const) {
      const picked = view(
        { ...two, interactions: { click: { variable: "picked", channel } } },
        rows,
      );
      await screen.findByText("chart");
      const leaf = data(chart.option ?? {})[0]?.children?.[0];
      act(() => chart.onClick?.({ name: leaf?.name ?? "", data: leaf }));
      expect(picked.at(-1)).toBe(value);
      expect(
        data(chart.option ?? {}).flatMap((g) => g.children?.map((c) => c.itemStyle.opacity)),
      ).toEqual(opacities);
      expect(draw(chart.option ?? {})).toContain(`fill="${faded}"`);
      cleanup();
    }
  });

  it("does nothing when the gap between rectangles is clicked", async () => {
    const picked = view(
      { ...two, interactions: { click: { variable: "picked", channel: "category" } } },
      rows,
    );
    await screen.findByText("chart");
    act(() => chart.onClick?.({ name: "revenue", data: { children: data(chart.option ?? {}) } }));
    expect(picked).toEqual([]);
  });

  it("draws any category text literally, with or without its own colour", () => {
    const odd = fromRows([
      { family: "{c}", revenue: 5 },
      { family: "constructor", revenue: 4 },
      { family: "<b>x</b>", revenue: 3 },
    ]);
    const options = { seriesColors: { "{c}": "transparent" }, labels: { content: "category" } };
    const dark = resolveTheme({ mode: "dark" }, true);
    const option = treemapOption({ ...one, options }, odd, dark);
    const svg = draw(option);
    for (const text of ["{c}", "constructor", "&lt;b&gt;x&lt;/b&gt;"])
      expect(svg).toContain(`>${text}<`);
    expect(data(option)[0]?.label.color).toBe(dark.text);
    expect(data(option)[1]?.itemStyle.color).toBe(dark.palette[1]);
    const opaque = { ...dark, palette: ["#ffff00ff"] };
    expect(data(treemapOption(one, odd, opaque))[0]?.label.color).toBe("#1d2026");
  });

  it("does nothing when a category header is clicked but the channel is detail", async () => {
    const picked = view(
      { ...two, interactions: { click: { variable: "picked", channel: "detail" } } },
      rows,
    );
    await screen.findByText("chart");
    act(() => chart.onClick?.({ name: "Office", data: data(chart.option ?? {})[0] }));
    expect(picked).toEqual([]);
  });

  it("says so when there is no data", async () => {
    view(one, rows, true);
    expect(await screen.findByText("No data")).toBeTruthy();
  });
});

describe("heatmap", () => {
  const heatmap = {
    type: "heatmap",
    encoding: {
      rows: { field: "day" },
      columns: { field: "hour" },
      values: { field: "visits" },
    },
  };
  const rows = [
    { day: "Mon", hour: 9, visits: 10 },
    { day: "Mon", hour: 12, visits: 40 },
    { day: "Fri", hour: 9, visits: 20 },
    { day: "Mon", hour: 9, visits: 20 },
  ];
  interface Built extends Record<string, unknown> {
    xAxis: { data: string[] };
    yAxis: { data: string[] };
    visualMap: { show: boolean; min: number; max: number; inRange: { color: string[] } };
    series: [
      {
        data: {
          value: number[];
          channels: Record<string, string>;
          itemStyle: { color: string };
          label: { color: string };
        }[];
      },
    ];
  }
  const build = (data: Record<string, unknown>[], options = {}) =>
    heatmapOption({ ...heatmap, options }, fromRows(data), light) as Built;

  it("validates its channels and options", () => {
    const bad = validateWidgetConfig(
      "h",
      { type: "heatmap", dataset: "d", options: { colorScale: { min: "red", max: "#000000" } } },
      builtinWidgets,
    );
    expect(bad.map((i) => i.code)).toEqual([
      "MISSING_CHANNEL",
      "MISSING_CHANNEL",
      "MISSING_CHANNEL",
      "INVALID_OPTION",
    ]);
  });

  it("aggregates each cell, keeps the data's order and leaves missing cells empty", () => {
    const option = build(rows, { dataLabels: { show: true } });
    expect(option.xAxis.data).toEqual(["9", "12"]);
    expect(option.yAxis.data).toEqual(["Mon", "Fri"]);
    expect(option.series[0].data.map((d) => d.value)).toEqual([
      [0, 0, 30],
      [1, 0, 40],
      [0, 1, 20],
    ]);
    expect(option.visualMap).toMatchObject({ show: true, min: 20, max: 40 });
    const svg = draw(option);
    for (const text of ["Mon", "Fri", num(30), num(40)]) expect(svg).toContain(`>${text}<`);
    expect(build(rows, { aggregate: "avg" }).series[0].data[0]?.value).toEqual([0, 0, 15]);
  });

  it("colours cells between the ends of the scale, with readable labels", () => {
    const option = build(rows, {
      colorScale: { min: "#ffffff", max: "#000000", minValue: 0, maxValue: 40 },
      legend: { show: false },
    });
    expect(option.visualMap).toMatchObject({ show: false, min: 0, max: 40 });
    expect(option.series[0].data.map((d) => d.label.color)).toEqual([
      "#ffffff",
      "#ffffff",
      "#1d2026",
    ]);
    expect(draw(option)).toMatch(/fill="(#000000|#000|rgb\(0,0,0\))"/);
    const clear = build(rows, { colorScale: { min: "transparent", mid: "#888888", max: "#000" } });
    expect(clear.visualMap.inRange.color).toEqual(["#ffffff", "#888888", "#000000"]);
  });

  it("accepts a scale that runs from a high value to a low one", () => {
    const option = build(rows, {
      colorScale: { min: "#ffffff", max: "#000000", minValue: 40, maxValue: 0 },
    });
    expect(option.visualMap).toMatchObject({
      min: 0,
      max: 40,
      text: [num(40), num(0)],
      inRange: { color: ["#000000", "#ffffff"] },
    });
    expect(option.series[0].data.map((d) => d.itemStyle.color)).toEqual([
      "#bfbfbf",
      "#ffffff",
      "#808080",
    ]);
  });

  it("draws equal values, empty categories and no values at all", () => {
    const equal = build([
      { day: null, hour: true, visits: 5 },
      { day: "Mon", hour: true, visits: 5 },
    ]);
    expect(equal.yAxis.data).toEqual(["(None)", "Mon"]);
    expect(equal.xAxis.data).toEqual(["Yes"]);
    expect(draw(equal)).not.toContain("NaN");
    const none = build([{ day: "Mon", hour: 9, visits: null }], { aggregate: "avg" });
    expect(none.series[0].data).toEqual([]);
    expect(draw(none)).not.toMatch(/NaN|Infinity/);
    expect(none.visualMap.inRange).toEqual(equal.visualMap.inRange);
  });

  it("sets the raw row or column of a clicked cell and dims the rest", async () => {
    const options = {
      colorScale: { min: "#000000", max: "#000000" },
      dataLabels: { show: true },
    };
    for (const [channel, type, value, dim] of [
      ["rows", "string", "Mon", [false, false, true]],
      ["columns", "number", 9, [false, true, false]],
    ] as const) {
      const picked = view(
        { ...heatmap, options, interactions: { click: { variable: "picked", channel } } },
        rows,
        false,
        type,
      );
      await screen.findByText("chart");
      const cells = () => (chart.option as Built).series[0].data;
      act(() => chart.onClick?.({ data: cells()[0] }));
      expect(picked.at(-1)).toBe(value);
      // Labels follow the dimmed colour, so they stay readable.
      expect(cells().map((d) => [d.itemStyle.color, d.label.color])).toEqual(
        dim.map((d) => (d ? ["#b3b3b3", "#1d2026"] : ["#000000", "#ffffff"])),
      );
      expect(draw(chart.option ?? {})).toMatch(/#b3b3b3|rgb\(179,179,179\)/);
      cleanup();
    }
  });

  it("says so when there is no data", async () => {
    view(heatmap, rows, true);
    expect(await screen.findByText("No data")).toBeTruthy();
  });
});

describe("radar chart", () => {
  const radar = {
    type: "radar-chart",
    encoding: {
      value3: { field: "delivery" },
      series: { field: "supplier" },
      value: { field: "quality", title: "Quality" },
      value2: { field: "price" },
    },
  };
  const rows = [
    { supplier: "Acme", quality: 4, price: 120, delivery: 3 },
    { supplier: "Bolt", quality: 2, price: 80, delivery: 5 },
    { supplier: "Acme", quality: 2, price: 60, delivery: 1 },
  ];
  interface Built extends Record<string, unknown> {
    radar: { indicator: { name: string; min: number; max: number }[] };
    legend: { show: boolean; data: string[] };
    tooltip: { valueFormatter: (value: unknown) => string };
    series: [
      {
        data: {
          name: string;
          value: unknown[];
          itemStyle: { color: string; opacity: number };
          areaStyle?: object;
        }[];
      },
    ];
  }
  const build = (widget: Widget, data: Record<string, unknown>[], options = {}) =>
    radarOption({ ...widget, options }, fromRows(data), light) as Built;

  it("needs three measures and validates its options", () => {
    const bad = validateWidgetConfig(
      "r",
      {
        type: "radar-chart",
        dataset: "d",
        encoding: { value: { field: "quality" } },
        options: { max: 0 },
      },
      builtinWidgets,
    );
    expect(bad.map((i) => i.code)).toEqual([
      "MISSING_CHANNEL",
      "MISSING_CHANNEL",
      "INVALID_OPTION",
    ]);
  });

  it("draws a shape per series with an axis per measure, in channel order", () => {
    const option = build(radar, rows);
    expect(option.radar.indicator).toEqual([
      expect.objectContaining({ name: "Quality", min: 0, max: 10 }),
      expect.objectContaining({ name: "price", min: 0, max: 200 }),
      expect.objectContaining({ name: "delivery", min: 0, max: 5 }),
    ]);
    expect(option.series[0].data.map((d) => [d.name, d.value])).toEqual([
      ["Acme", [6, 180, 4]],
      ["Bolt", [2, 80, 5]],
    ]);
    expect(option.legend.show).toBe(true);
    const svg = draw(option);
    for (const text of ["Quality", "price", "delivery", "Acme", "Bolt"])
      expect(svg).toContain(`>${text}<`);
  });

  it("extends a shared maximum that a value exceeds", () => {
    const option = build(radar, rows, { max: 150 });
    expect(option.radar.indicator.map((i) => i.max)).toEqual([200, 200, 200]);
  });

  it("draws small shapes over large ones, keeping colours and legend in the data's order", () => {
    const option = build(radar, [
      { supplier: "Small", quality: 1, price: 1, delivery: 1 },
      { supplier: "Large", quality: 5, price: 5, delivery: 5 },
    ]);
    expect(option.series[0].data.map((d) => [d.name, d.itemStyle.color])).toEqual([
      ["Large", light.palette[1]],
      ["Small", light.palette[0]],
    ]);
    expect(option.legend.data).toEqual(["Small", "Large"]);
  });

  it("shows a missing value as missing in the tooltip", () => {
    expect(build(radar, rows).tooltip.valueFormatter(Number.NaN)).toBe("—");
  });

  it("wraps long axis names", () => {
    const encoding = {
      ...radar.encoding,
      value: { field: "quality", title: "Average response time" },
    };
    const svg = draw(build({ ...radar, encoding }, rows));
    for (const text of ["Average", "response", "time"]) expect(svg).toContain(`>${text}<`);
  });

  it("averages on one shared scale, without fill", () => {
    const option = build(radar, rows, { aggregate: "avg", max: 100, fill: false });
    expect(option.radar.indicator.map((i) => i.max)).toEqual([100, 100, 100]);
    expect(option.series[0].data[0]).toMatchObject({ value: [3, 90, 2] });
    expect(option.series[0].data[0]?.areaStyle).toBeUndefined();
  });

  it("draws one shape without a series, and empty or negative values", () => {
    const { series: _, ...encoding } = radar.encoding;
    const option = build({ type: "radar-chart", title: "Suppliers", encoding }, [
      { quality: null, price: -30, delivery: 4 },
    ]);
    expect(option.series[0].data.map((d) => [d.name, d.value])).toEqual([
      ["Suppliers", [null, -30, 4]],
    ]);
    expect(option.radar.indicator.map((i) => [i.min, i.max])).toEqual([
      [0, 100],
      [-50, 0],
      [0, 5],
    ]);
    expect(option.legend.show).toBe(false);
    expect(draw(option)).not.toContain("NaN");
    expect(build(radar, [{ ...rows[0], supplier: null }]).series[0].data[0]?.name).toBe("(None)");
  });

  it("sets the series of a clicked shape and dims the rest", async () => {
    const picked = view(
      { ...radar, interactions: { click: { variable: "picked", channel: "series" } } },
      rows,
    );
    await screen.findByText("chart");
    const shapes = () => (chart.option as Built).series[0].data;
    act(() => chart.onClick?.({ name: "Bolt", data: shapes()[1] }));
    expect(picked.at(-1)).toBe("Bolt");
    expect(shapes().map((d) => d.itemStyle.opacity)).toEqual([DIMMED, 1]);
  });

  it("says so when there is no data", async () => {
    view(radar, rows, true);
    expect(await screen.findByText("No data")).toBeTruthy();
  });
});
