// @vitest-environment jsdom
import { builtinWidgets, createDashboard, validateWidgetConfig, type Widget } from "@tauler/core";
import { createDataEngine, fromRows, memoryAdapter } from "@tauler/data";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { candlesAreThin } from "./chartOptions.js";
import type { ChartClick } from "./EChart.js";
import { createChart } from "./echartsRuntime.js";
import {
  boxPlotOption,
  builtinMaps,
  builtinRenderers,
  candlestickOption,
  DashboardViewer,
  DIMMED,
  formatNumber,
  funnelOption,
  heatmapOption,
  histogramOption,
  loadMap,
  locatePins,
  type MapData,
  mapRenderers,
  pieOption,
  pinMapOption,
  radarOption,
  regionMapOption,
  resolveTheme,
  sankeyOption,
  sunburstOption,
  treemapOption,
  type WidgetRendererProps,
  waterfallOption,
} from "./index.js";

/** Props of the last chart rendered: jsdom has no layout, so tests call its click handler. */
const chart: {
  option?: Record<string, unknown>;
  onClick?: ((p: ChartClick) => void) | undefined;
  label?: string;
  view?: Record<string, unknown>;
  instance?: { current: unknown };
} = {};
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
  // Without what safeText puts inside names like "constructor".
  return svg.replaceAll("\u2060", "");
}

/** Render one widget over `rows` in the viewer, `empty` to filter every row out. */
function view(
  widget: Widget,
  rows: Record<string, unknown>[],
  empty = false,
  click?: string,
  renderers = builtinRenderers,
) {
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
      renderers={renderers}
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
    expect(draw(funnelOption(funnel, fromRows(deals), clear))).toMatch(/stroke="#1d2b27"/);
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
      ["category", "Office", [undefined, undefined, DIMMED], "#bfd1cb"],
      ["detail", "Basic", [undefined, DIMMED, undefined], "#ecc7bc"],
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

  it("nests up to four levels under headers, without inventing depth", () => {
    const deep = {
      type: "treemap",
      encoding: {
        category: { field: "a" },
        detail: { field: "b" },
        detail2: { field: "c" },
        detail3: { field: "d" },
        value: { field: "n" },
      },
    };
    expect(validateWidgetConfig("t", { ...deep, dataset: "d" }, builtinWidgets)).toEqual([]);
    const option = treemapOption(
      deep,
      fromRows([
        { a: "EU", b: "ES", c: "Cat", d: "Girona", n: 4 },
        { a: "EU", b: "ES", c: "Cat", d: "Lleida", n: 2 },
        { a: "EU", b: "ES", c: null, d: null, n: 3 },
        { a: "EU", b: "FR", c: null, d: "Girona", n: 1 },
      ]),
      light,
      { channel: "detail2", isSelected: (text) => text === "Cat" },
    );
    const leaves: [string, number, number | undefined][] = [];
    const walk = (nodes: (Leaf & { children?: Leaf[] })[]) => {
      for (const node of nodes)
        if (node.children) walk(node.children);
        else leaves.push([node.name, node.value, node.itemStyle.opacity]);
    };
    walk(data(option));
    expect(leaves).toEqual([
      ["EU › ES › Cat › Girona", 4, undefined],
      ["EU › ES › Cat › Lleida", 2, undefined],
      ["EU › ES › (None)", 3, DIMMED],
      ["EU › FR › (None) › Girona", 1, DIMMED],
    ]);
    const svg = draw(option);
    // Headers name their own level only.
    for (const text of ["EU", "ES", "Cat", "FR", "Girona"]) expect(svg).toContain(`>${text}<`);
  });

  it("paints groups too small to show what is in them in their category's colour", () => {
    const entries = Array.from({ length: 96 }, (_, i) => ({
      a: `a${i % 4}`,
      b: `b${i % 16}`,
      c: `c${i % 48}`,
      d: `d${i}`,
      n: 1 + (i % 7) ** 4,
    }));
    const deep = {
      type: "treemap",
      encoding: {
        category: { field: "a" },
        detail: { field: "b" },
        detail2: { field: "c" },
        detail3: { field: "d" },
        value: { field: "n" },
      },
    };
    const fills = (selection?: Parameters<typeof treemapOption>[3]) => {
      const svg = draw(treemapOption(deep, fromRows(entries), light, selection));
      return new Set([...svg.matchAll(/<path[^>]* fill="([^"]+)"/g)].map((m) => m[1]));
    };
    const allowed = [...light.palette.slice(0, 4), light.surface, "none"];
    expect([...fills()].filter((f) => !allowed.includes(f ?? ""))).toEqual([]);
    const faded = fills({ channel: "category", isSelected: () => false });
    expect([...faded].filter((f) => light.palette.includes(f ?? ""))).toEqual([]);
  });

  it("adds empty details to a detail written like the empty label", () => {
    const entries = [
      { family: "x", product: "(None)", revenue: 1 },
      { family: "x", product: null, revenue: 2 },
    ];
    const [x] = data(treemapOption(two, fromRows(entries), light));
    expect(x?.children?.map((c) => [c.name, c.value])).toEqual([["x › (None)", 3]]);
    // Summed before totals of zero or less are left out.
    const left = (revenues: number[]) => {
      const pair = entries.map((e, i) => ({ ...e, revenue: revenues[i] }));
      return data(treemapOption(two, fromRows(pair), light)).map((d) =>
        d.children?.map((c) => c.value),
      );
    };
    expect([left([-1, 1]), left([-4, 10]), left([10, -4])]).toEqual([[], [[6]], [[6]]]);
  });

  it("ignores a selection on a level it does not have", () => {
    const selection = { channel: "detail", isSelected: () => false };
    const option = treemapOption(one, fromRows(rows), light, selection);
    expect(data(option).map((d) => d.itemStyle.opacity)).toEqual([undefined, undefined]);
  });

  it("keeps one- and two-level documents as they were", () => {
    // Written down from the version that had two levels only.
    const entries = [
      ["Nothing", "x", null],
      ["Office", "Basic", 30],
      ["Tech", "Basic", 50],
      ["Office", "Pro", 10],
      ["Office", "Basic", 5],
      ["Tech", null, 3],
      ["Tech", "Refund", -5],
      ["Office", "Zero", 0],
    ];
    const frame = fromRows(
      entries.map(([family, product, revenue]) => ({ family, product, revenue })),
    );
    const read = (widget: Widget) =>
      data(treemapOption(widget, frame, light)).map((d) => [
        d.name,
        d.channels,
        ...(d.children ?? [d]).map((c) => [c.name, c.value, c.channels, c.itemStyle.color]),
      ]);
    const [, blue, green] = light.palette;
    expect(read(one)).toEqual([
      ["Office", { category: "Office" }, ["Office", 45, { category: "Office" }, blue]],
      ["Tech", { category: "Tech" }, ["Tech", 48, { category: "Tech" }, green]],
    ]);
    const path = (category: string, detail: string) => ({ category, detail });
    expect(read(two)).toEqual([
      [
        "Office",
        { category: "Office" },
        ["Office › Basic", 35, path("Office", "Basic"), blue],
        ["Office › Pro", 10, path("Office", "Pro"), blue],
      ],
      [
        "Tech",
        { category: "Tech" },
        ["Tech › Basic", 50, path("Tech", "Basic"), green],
        ["Tech › (None)", 3, path("Tech", "(None)"), green],
      ],
    ]);
  });
});

describe("sunburst", () => {
  const sunburst: Widget = {
    type: "sunburst",
    encoding: {
      category: { field: "a" },
      detail: { field: "b" },
      detail2: { field: "c" },
      value: { field: "n" },
    },
  };
  interface Arc {
    name: string;
    value: number;
    channels: Record<string, string>;
    itemStyle: { color: string };
    label: { color: string; minAngle: number; formatter: () => string };
    children: Arc[];
  }
  type Entry = [unknown, unknown, unknown, unknown];
  const rowsOf = (entries: Entry[]) => entries.map(([a, b, c, n]) => ({ a, b, c, n }));
  const series = (option: Record<string, unknown>) =>
    (option.series as [{ data: Arc[]; nodeClick: unknown; label: { width: number } }])[0];
  const build = (entries: Entry[], options: Widget["options"] = {}) =>
    sunburstOption({ ...sunburst, options }, fromRows(rowsOf(entries)), light);
  const arcs = (nodes: Arc[]): Arc[] => nodes.flatMap((n) => [n, ...arcs(n.children)]);
  const read = (entries: Entry[]) =>
    arcs(series(build(entries)).data).map((arc) => [arc.name, arc.value]);

  it("validates its channels and options", () => {
    const check = (w: Partial<Widget>) =>
      validateWidgetConfig("w", { ...sunburst, dataset: "d", ...w }, builtinWidgets).map(
        (i) => i.code,
      );
    expect(check({ options: { labels: { content: "all" } } })).toEqual([]);
    expect(check({ encoding: { detail: { field: "b" } } })).toEqual([
      "MISSING_CHANNEL",
      "MISSING_CHANNEL",
    ]);
  });

  it("sums each level, keeping equal names under different parents apart", () => {
    const entries: Entry[] = [
      ["x", "Other", "p", 1],
      ["y", "Other", "p", 2],
      ["x", "Other", "q", 3],
      ["x", "Other", "p", 4],
    ];
    expect(read(entries)).toEqual([
      ["x", 8],
      ["x › Other", 8],
      ["x › Other › p", 5],
      ["x › Other › q", 3],
      ["y", 2],
      ["y › Other", 2],
      ["y › Other › p", 2],
    ]);
  });

  it("ends a branch where its levels are empty, and names an empty level in between", () => {
    const entries: Entry[] = [
      ["x", "b", "c", 1],
      ["x", "b", null, 2],
      ["x", null, undefined, 4],
      ["x", null, "c", 8],
      [null, null, null, 16],
    ];
    // Each part has all that is in it, so what ends at it is a gap in the next ring.
    expect(read(entries)).toEqual([
      ["x", 15],
      ["x › b", 3],
      ["x › b › c", 1],
      ["x › (None)", 8],
      ["x › (None) › c", 8],
      ["(None)", 16],
    ]);
  });

  it("leaves out totals of zero or less, and counts them and rows without a number", async () => {
    const entries: Entry[] = [
      ["x", "b", "c", 5],
      ["x", "b", "d", -3],
      ["x", "e", "f", 0],
      ["x", "g", null, 0.1],
      ["x", "g", null, 0.2],
      ["x", "g", null, -0.3],
      ["empty", "b", "c", null],
      ["y", "b", "c", "7"],
      ["z", null, null, 2],
    ];
    expect(read(entries)).toEqual([
      ["x", 5],
      ["x › b", 5],
      ["x › b › c", 5],
      ["z", 2],
    ]);
    // Colours do not depend on which parts have something to draw.
    expect(series(build(entries)).data[1]?.itemStyle.color).toBe(light.palette[3]);
    view(sunburst, rowsOf(entries));
    await screen.findByText("chart");
    expect(screen.getByText("2 rows without a number")).toBeTruthy();
    expect(screen.getByText("3 parts with a total of zero or less")).toBeTruthy();
  });

  it("sets the raw value of any level, without zooming in too", async () => {
    const entries: Entry[] = [
      ["x", 1, "p", 1],
      ["x", 2, null, 2],
      ["y", 1, "q", 3],
    ];
    const click = { click: { variable: "picked", channel: "detail" } };
    const picked = view({ ...sunburst, interactions: click }, rowsOf(entries), false, "number");
    await screen.findByText("chart");
    const now = () => series(chart.option ?? {});
    expect(now().nodeClick).toBe(false);
    const arc = (name: string) => arcs(now().data).find((a) => a.name === name);
    act(() => chart.onClick?.({ name: "x", data: arc("x") }));
    expect(picked.at(-1) ?? null).toBeNull();
    const before = arc("x › 1")?.itemStyle.color;
    act(() => chart.onClick?.({ name: "p", data: arc("x › 1 › p") }));
    expect(picked.at(-1)).toBe(1);
    // What holds a selected part stays as it was; the rest fades.
    expect(arc("x › 1")?.itemStyle.color).toBe(before);
    expect(arc("y")?.itemStyle.color).toBe(light.palette[1]);
    expect(arc("x › 2")?.itemStyle.color).not.toBe(before);
    cleanup();
    view(sunburst, rowsOf(entries));
    await screen.findByText("chart");
    expect(now().nodeClick).toBe("rootToNode");
  });

  it("paints each ring paler than the one inside it, with labels that can be read", () => {
    const [x] = series(build([["x", "b", "c", 1]], { seriesColors: { x: "#000" } })).data;
    const ring = arcs(x ? [x] : []);
    expect(ring.map((a) => a.itemStyle.color)).toEqual(["#000", "#333332", "#5c5b5a"]);
    expect(ring.map((a) => a.label.color)).toEqual(["#ffffff", "#ffffff", "#ffffff"]);
  });

  it("cuts labels to the width of a ring and draws any text literally", () => {
    const entries: Entry[] = [
      ["{b}", "constructor", "A name that is much longer than its ring", 1],
      ["<i>", "__proto__", "<i>", 1],
    ];
    expect(draw(build(entries))).toMatch(/>A [^<]*\.\.\.</);
    expect(draw(build(entries))).not.toContain("longer than its ring");
    const size = { width: 1600, height: 1600 };
    const svg = draw(sunburstOption(sunburst, fromRows(rowsOf(entries)), light, undefined, size));
    for (const text of ["{b}", "constructor", "__proto__", "&lt;i&gt;"])
      expect(svg).toContain(`>${text}<`);
    expect(draw(build(entries, { labels: { show: false } }))).not.toContain("<text");
    expect(series(build(entries, { labels: { content: "all" } })).data[0]?.label.formatter()).toBe(
      "{b}\n1",
    );
  });

  it("leaves labels out of parts too thin for them, and fits them to the rings", () => {
    const entries: Entry[] = [
      ["Wide", "b", null, 1000],
      ["Thin", "b", null, 5],
    ];
    const svg = draw(build(entries));
    expect(svg).toContain(">Wide<");
    expect(svg).not.toContain(">Thin<");
    // Two levels have something to draw, and zooming in adds a ring for the centre.
    expect(series(build(entries)).label.width).toBeCloseTo(146 / 3 - 4);
    const click = { click: { variable: "v", channel: "detail" } };
    const frame = fromRows(rowsOf(entries));
    const clicked = sunburstOption({ ...sunburst, interactions: click }, frame, light);
    expect(series(clicked).label.width).toBeCloseTo(146 / 2 - 4);
  });

  it("zooms in on a part, and shows the way back", () => {
    const entries: Entry[] = [
      ["x", "b", "c", 1],
      ["y", "d", "e", 1],
    ];
    const drawn = createChart(null, undefined, {
      renderer: "svg",
      ssr: true,
      width: 80,
      height: 80,
    });
    const size = { width: 80, height: 80 };
    drawn.setOption(sunburstOption(sunburst, fromRows(rowsOf(entries)), light, undefined, size));
    expect(drawn.renderToSVGString()).not.toContain("←");
    drawn.dispatchAction({ type: "sunburstRootToNode", seriesIndex: 0, targetNodeId: "x" });
    const svg = drawn.renderToSVGString();
    expect(svg).toContain(">←<");
    expect(svg).toContain(`fill="${light.surface}"`);
    expect(svg).not.toContain(light.palette[1]);
    drawn.dispose();
    // With one level there is nothing to zoom in on.
    expect(series(build([["x", null, null, 1]])).nodeClick).toBe(false);
  });

  it("fades what is not selected, keeps see-through colours and ignores other channels", () => {
    const entries: Entry[] = [
      ["x", "b", null, 1],
      ["y", "b", null, 1],
    ];
    const seriesColors = { x: "#00000080", y: "transparent" };
    const colors = (channel: string) =>
      arcs(
        series(
          sunburstOption(
            { ...sunburst, options: { seriesColors } },
            fromRows(rowsOf(entries)),
            light,
            {
              channel,
              isSelected: () => false,
            },
          ),
        ).data,
      ).map((arc) => arc.itemStyle.color);
    expect(colors("category")).toEqual(["#b3b2af80", "#c2c1be80", "transparent", "transparent"]);
    expect(colors("gone")).toEqual(["#00000080", "#33333280", "transparent", "transparent"]);
  });

  it("formats values and turns tooltips off", () => {
    const options = { format: { suffix: " kg" }, tooltip: false };
    const { tooltip } = build([["x", null, null, 5]], options) as unknown as {
      tooltip: { show: boolean; valueFormatter: (v: unknown) => string };
    };
    expect(tooltip.show).toBe(false);
    expect(tooltip.valueFormatter(5)).toBe("5 kg");
  });

  it("fits its rings to the room it has", async () => {
    const entries: Entry[] = [["x", "b", "c", 1]];
    const sizes = ["clientWidth", "clientHeight"] as const;
    const spies = sizes.map((side, i) =>
      vi.spyOn(HTMLElement.prototype, side, "get").mockReturnValue([500, 68][i] ?? 0),
    );
    view(sunburst, rowsOf(entries));
    await screen.findByText("chart");
    expect(series(chart.option ?? {})).toMatchObject({ radius: [0, 30], label: { show: false } });
    cleanup();
    const flow = { from: { field: "a" }, to: { field: "b" }, value: { field: "n" } };
    view({ type: "sankey", encoding: flow }, rowsOf(entries));
    await screen.findByText("chart");
    expect(chart.option?.series).toMatchObject([{ top: 8, nodeGap: 52 / 3 / 2 }]);
    for (const spy of spies) spy.mockRestore();
  });

  it("says so when there is no data or no part to draw", async () => {
    view(sunburst, rowsOf([["x", null, null, 5]]), true);
    expect(await screen.findByText("No data")).toBeTruthy();
    cleanup();
    view(sunburst, rowsOf([["x", null, null, -5]]));
    expect(await screen.findByText("No part has a total above zero")).toBeTruthy();
    expect(screen.getByText("1 part with a total of zero or less")).toBeTruthy();
  });
});

describe("sankey diagram", () => {
  const sankey: Widget = {
    type: "sankey",
    encoding: { from: { field: "a" }, to: { field: "b" }, value: { field: "n" } },
  };
  interface Read {
    tooltip: { valueFormatter: (v: unknown) => string };
    series: [
      {
        data: {
          name: string;
          channels: Record<string, string>;
          itemStyle: { color: string; opacity?: number };
          label: { position: string; formatter: () => string };
        }[];
        links: {
          source: string;
          target: string;
          value: number;
          channels: Record<string, string>;
          lineStyle?: { opacity: number };
        }[];
      },
    ];
  }
  type Entry = [unknown, unknown, unknown];
  const rowsOf = (entries: Entry[]) => entries.map(([a, b, n]) => ({ a, b, n }));
  const build = (entries: Entry[], options: Widget["options"] = {}) =>
    sankeyOption({ ...sankey, options }, fromRows(rowsOf(entries)), light) as unknown as Read;
  const links = (entries: Entry[]) =>
    build(entries).series[0].links.map((l) => [l.source, l.target, l.value]);

  it("validates its channels and options", () => {
    const check = (w: Partial<Widget>) =>
      validateWidgetConfig("w", { ...sankey, dataset: "d", ...w }, builtinWidgets).map(
        (i) => i.code,
      );
    expect(check({ options: { labels: { content: "all" } } })).toEqual([]);
    expect(check({ encoding: { from: { field: "a" } } })).toEqual([
      "MISSING_CHANNEL",
      "MISSING_CHANNEL",
    ]);
    expect(check({ options: { labels: { content: "percent" } } })).toEqual(["INVALID_OPTION"]);
  });

  it("adds up equal pairs, negative amounts included, and joins steps by name", () => {
    const entries: Entry[] = [
      ["Web", "Cart", 5],
      ["Shop", "Cart", 2],
      ["Web", "Cart", 4],
      ["Cart", "Paid", 8],
      ["Shop", "Cart", -0.5],
    ];
    expect(links(entries)).toEqual([
      ["Web", "Cart", 9],
      ["Shop", "Cart", 1.5],
      ["Cart", "Paid", 8],
    ]);
    const places = build(entries, { labels: { content: "all" } }).series[0].data;
    // As high as the larger side: 10.5 come into the cart and 8 leave it.
    expect(places.map((p) => p.label.formatter())).toEqual([
      "Web: 9",
      `Cart: ${num(10.5)}`,
      `Shop: ${num(1.5)}`,
      "Paid: 8",
    ]);
    expect(places.map((p) => p.label.position)).toEqual(["right", "right", "right", "left"]);
    const svg = draw(build(entries) as unknown as Record<string, unknown>);
    for (const name of ["Web", "Cart", "Shop", "Paid"]) expect(svg).toContain(`>${name}<`);
  });

  it("counts what it does not draw", async () => {
    const entries: Entry[] = [
      ["a", "b", 3],
      ["a", "c", null],
      ["a", "c", "4"],
      ["b", "b", 2],
      [null, null, 1],
      ["a", "d", 0],
      ["a", "e", -1],
      // Cancels out, though not in binary decimals.
      ["a", "f", 0.1],
      ["a", "f", 0.2],
      ["a", "f", -0.3],
    ];
    expect(links(entries)).toEqual([["a", "b", 3]]);
    view(sankey, rowsOf(entries));
    await screen.findByText("chart");
    expect(screen.getByText("2 rows without a number")).toBeTruthy();
    expect(screen.getByText("2 rows from a place to itself")).toBeTruthy();
    expect(screen.getByText("3 flows with a total of zero or less")).toBeTruthy();
    expect(screen.queryByText(/Too many/)).toBeNull();
  });

  it("names the loop of circular flows instead of drawing them", async () => {
    view(
      sankey,
      rowsOf([
        // Only leads away from the loop, so no part of it.
        ["End", "Further", 1],
        ["Start", "constructor", 1],
        ["constructor", "{b}", 1],
        ["{b}", "Back", 1],
        ["Back", "constructor", 1],
        ["Back", "End", 1],
      ]),
    );
    expect(await screen.findByText("Flows go in a circle")).toBeTruthy();
    const message = screen.getByText(/cannot draw/).textContent ?? "";
    const loop = (/started: (.*)\. Filter/.exec(message)?.[1] ?? "").split(" → ");
    // It may start at any of its places.
    expect(loop).toHaveLength(4);
    expect(loop[0]).toBe(loop[3]);
    expect(`${loop.join()},${loop.slice(1).join()}`).toContain("constructor,{b},Back");
    expect(screen.queryByText("chart")).toBeNull();
  });

  it("shortens a long loop, and draws one that has no amount left", async () => {
    const ring = Array.from({ length: 5000 }, (_, i): Entry => [`p${i}`, `p${(i + 1) % 5000}`, 1]);
    view(sankey, rowsOf(ring));
    expect((await screen.findByText(/cannot draw/)).textContent).toMatch(/(p\d+ → ){5}… → p\d+\./);
    cleanup();
    view(sankey, rowsOf([...ring.slice(0, 3), ["p3", "p0", 1], ["p3", "p0", -1]]));
    expect(await screen.findByText("chart")).toBeTruthy();
  });

  it("draws only the largest of too many flows, in data order, and says so", async () => {
    const many = Array.from({ length: 3000 }, (_, i): Entry => [`a${i}`, `b${i}`, i + 1]);
    const drawn = links(many);
    expect(drawn).toHaveLength(50);
    expect(drawn[0]).toEqual(["a2950", "b2950", 2951]);
    expect(drawn.at(-1)).toEqual(["a2999", "b2999", 3000]);
    view(sankey, rowsOf(many));
    expect(
      await screen.findByText("Too many flows to draw: these are the 50 largest of 3000"),
    ).toBeTruthy();
    const dense = Array.from(
      { length: 900 },
      (_, i): Entry => [`a${i % 30}`, `b${Math.floor(i / 30)}`, i + 1],
    );
    expect(links(dense)).toHaveLength(500);
  });

  it("sets the raw place on one side of a click, and dims the rest", async () => {
    const entries: Entry[] = [
      [1, "x", 5],
      [2, "x", 3],
      ["x", true, 4],
    ];
    const click = { click: { variable: "picked", channel: "from" } };
    const picked = view({ ...sankey, interactions: click }, rowsOf(entries), false, "number");
    await screen.findByText("chart");
    const read = () => (chart.option as unknown as Read).series[0];
    // "Yes" is where a flow ends, never where one starts.
    const end = read().data.find((p) => p.name === "Yes");
    act(() => chart.onClick?.({ name: "Yes", data: end }));
    expect(picked.filter((v) => v !== undefined && v !== null)).toEqual([]);
    act(() => chart.onClick?.({ data: read().links[1] }));
    expect(picked.at(-1)).toBe(2);
    expect(read().links.map((l) => l.lineStyle?.opacity)).toEqual([0.08, undefined, 0.08]);
    const dim = Object.fromEntries(read().data.map((p) => [p.name, p.itemStyle.opacity]));
    expect(dim).toEqual({ "1": DIMMED, "2": undefined, x: undefined, Yes: DIMMED });
    cleanup();

    const to = { click: { variable: "picked", channel: "to" } };
    const reached = view({ ...sankey, interactions: to }, rowsOf(entries), false, "boolean");
    await screen.findByText("chart");
    act(() => chart.onClick?.({ name: "Yes", data: end }));
    expect(reached.at(-1)).toBe(true);
    expect(read().links.map((l) => l.lineStyle?.opacity)).toEqual([0.08, 0.08, undefined]);
    // Nothing flows into "1".
    act(() => chart.onClick?.({ name: "1", data: read().data.find((p) => p.name === "1") }));
    expect(reached.at(-1)).toBe(true);
  });

  it("keeps a height for every place, however low the chart", () => {
    const entries = Array.from({ length: 40 }, (_, i): Entry => ["all", `p${i}`, 1 + i]);
    for (const height of [12, 30, 75, 300]) {
      const size = { width: 300, height };
      const option = sankeyOption(sankey, fromRows(rowsOf(entries)), light, undefined, size);
      const drawn = createChart(null, undefined, { renderer: "svg", ssr: true, ...size });
      drawn.setOption(option);
      const model = (
        drawn as unknown as {
          getModel: () => {
            getSeriesByIndex: (i: number) => {
              getGraph: () => { nodes: { getLayout: () => { y: number; dy: number } }[] };
            };
          };
        }
      ).getModel();
      const bars = model.getSeriesByIndex(0).getGraph().nodes;
      expect(bars).toHaveLength(41);
      // The first place holds everything: more than half of the height.
      expect(bars[0]?.getLayout().dy).toBeGreaterThan(height / 3);
      for (const bar of bars) expect(bar.getLayout().dy).toBeGreaterThan(0);
      drawn.dispose();
    }
  });

  it("leaves out labels that would overlap, or all of them", () => {
    const entries = Array.from({ length: 80 }, (_, i): Entry => ["all", `p${i}`, 1]);
    const count = (options: Widget["options"]) =>
      draw(build(entries, options) as unknown as Record<string, unknown>).split("<text").length - 1;
    expect(count({})).toBeGreaterThan(5);
    expect(count({})).toBeLessThan(45);
    expect(count({ labels: { show: false } })).toBe(0);
  });

  it("formats amounts and turns tooltips off", () => {
    const options = {
      labels: { content: "value" },
      format: { suffix: " kg" },
      tooltip: false,
    } as const;
    const option = build([["a", "b", 5]], options);
    expect(option.series[0].data[0]?.label.formatter()).toBe("5 kg");
    expect(option.tooltip.valueFormatter(5)).toBe("5 kg");
    expect(option.tooltip).toMatchObject({ show: false });
  });

  it("draws text that looks like a template as it is, and places by their own colour", () => {
    const option = build([["{b}", "{a|x}", 1]], { seriesColors: { "{b}": "#123456" } });
    const svg = draw(option as unknown as Record<string, unknown>);
    expect(svg).toContain(">{b}<");
    expect(svg).toContain(">{a|x}<");
    expect(svg).toContain("#123456");
  });

  it("says so when there is no data or no flow", async () => {
    view(sankey, rowsOf([["a", "b", 5]]), true);
    expect(await screen.findByText("No data")).toBeTruthy();
    cleanup();
    view(sankey, rowsOf([["a", "a", 5]]));
    expect(await screen.findByText("No flow has a total above zero")).toBeTruthy();
    expect(screen.getByText("1 row from a place to itself")).toBeTruthy();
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
        dim.map((d) => (d ? ["#b3b2af", "#1d2026"] : ["#000000", "#ffffff"])),
      );
      expect(draw(chart.option ?? {})).toMatch(/#b3b2af|rgb\(179,178,175\)/);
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

/** Two square provinces: names that are also object keys, an alias each shares. */
const provinces: MapData = {
  type: "FeatureCollection",
  features: ["constructor", "Girona"].map((name, i) => ({
    type: "Feature",
    properties: { name, aliases: ["shared", `0${i + 1}`, ...(i ? ["constructor"] : [])] },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [i, 40],
          [i + 1, 40],
          [i + 1, 41],
          [i, 40],
        ],
      ],
    },
  })),
};

describe("maps", () => {
  const world = () => loadMap(builtinMaps.world as () => Promise<MapData>);

  it("has closed shapes in range for every country, and no alias that means two", async () => {
    const data = await builtinMaps.world?.();
    expect(data?.features).toHaveLength(240);
    const { region } = await world();
    for (const { properties, geometry } of data?.features ?? []) {
      for (const text of [properties.name, ...(properties.aliases ?? [])])
        expect([text, region(text)]).toEqual([text, properties.name]);
      const polygons = (
        geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates
      ) as number[][][][];
      for (const ring of polygons.flat()) {
        expect(ring.length).toBeGreaterThan(3);
        expect(ring.at(-1)).toEqual(ring[0]);
        expect(ring.every(([x = 999, y = 999]) => Math.abs(x) < 180.1 && Math.abs(y) < 90)).toBe(
          true,
        );
      }
    }
  });

  it("keeps the islands of larger countries", async () => {
    const data = await builtinMaps.world?.();
    const islands = { Spain: [-16.6, 28.3], Portugal: [-25.5, 37.8], France: [-61, 14.6] };
    for (const [name, [lon = 0, lat = 0]] of Object.entries(islands)) {
      const shapes = data?.features.find((f) => f.properties.name === name)?.geometry.coordinates;
      const near = (shapes as number[][][][]).some(([ring]) =>
        ring?.every(([x = 0, y = 0]) => Math.abs(x - lon) < 1 && Math.abs(y - lat) < 1),
      );
      expect([name, near]).toEqual([name, true]);
    }
  });

  it("matches codes, English names and common aliases, and never guesses", async () => {
    const { region } = await world();
    for (const [text, name] of [
      ["ES", "Spain"],
      ["esp", "Spain"],
      ["  SPAIN ", "Spain"],
      ["FR", "France"],
      ["NO", "Norway"],
      ["AU", "Australia"],
      ["cote d’ivoire", "Côte d'Ivoire"],
      ["Curacao", "Curaçao"],
      ["Trinidad & Tobago", "Trinidad and Tobago"],
      ["UK", "United Kingdom"],
      ["USA", "United States"],
      ["Türkiye", "Turkey"],
      ["Korea, Rep.", "South Korea"],
      ["Congo, Dem. Rep.", "Democratic Republic of the Congo"],
      ["Viet Nam", "Vietnam"],
      ["Korea (Republic of)", "South Korea"],
      ["Congo, Democratic Republic of the", "Democratic Republic of the Congo"],
      ["CX", "Indian Ocean Territories"],
    ])
      expect([text, region(text)]).toEqual([text, name]);
    for (const text of ["Spian", "Korea", "Kashmir", "España", "", "toString", "__proto__", 724])
      expect([text, region(text)]).toEqual([text, undefined]);
    for (const value of [null, undefined, true, { name: "Spain" }, ["ES"]])
      expect(region(value)).toBeUndefined();
  });

  it("prefers a name to an alias, and matches nothing by an alias of two regions", async () => {
    const { region, regions } = await loadMap(async () => provinces);
    expect(regions).toEqual(["constructor", "Girona"]);
    expect(region("Constructor")).toBe("constructor");
    expect(region("02")).toBe("Girona");
    expect(region("shared")).toBeUndefined();
  });

  it("loads a map once, and again after a failure", async () => {
    const good = vi.fn(async () => provinces);
    await Promise.all([loadMap(good), loadMap(good)]);
    expect(good).toHaveBeenCalledTimes(1);
    const bad = vi
      .fn(async () => provinces)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ type: "FeatureCollection", features: [{}] } as never);
    await expect(loadMap(bad)).rejects.toThrow("offline");
    await expect(loadMap(bad)).rejects.toThrow("whose features have a name");
    expect((await loadMap(bad)).region("girona")).toBe("Girona");
  });
});

describe("region map", () => {
  const map = {
    type: "region-map",
    encoding: { location: { field: "country" }, value: { field: "sales" } },
  };
  const rows = [
    { country: "ES", sales: 10 },
    { country: "Spain", sales: 30 },
    { country: "Brazil", sales: 0 },
    { country: "FRA", sales: null },
    { country: "Atlantis", sales: 5 },
    { country: "{b}", sales: 5 },
    { country: null, sales: 5 },
    { country: "constructor", sales: 5 },
  ];
  interface Region {
    name: string;
    value: number | null;
    channels?: Record<string, string>;
    itemStyle: { areaColor: string; opacity?: number; decal?: object };
  }
  interface Built extends Record<string, unknown> {
    visualMap: { show: boolean; min: number; max: number };
    tooltip: { valueFormatter: (value: unknown) => string };
    series: [{ data: Region[]; top: number; right: number }];
  }
  const build = async (data: Record<string, unknown>[], options = {}) =>
    regionMapOption(
      { ...map, options },
      fromRows(data),
      light,
      await loadMap(builtinMaps.world as () => Promise<MapData>),
    ) as Built;
  const find = (option: unknown, name: string) =>
    (option as Built).series[0].data.find((r) => r.name === name) as Region;

  it("validates its channels and options", () => {
    const bad = validateWidgetConfig(
      "m",
      { type: "region-map", dataset: "d", options: { map: "", url: "https://example.com" } },
      builtinWidgets,
    );
    expect(bad.map((i) => i.code)).toEqual([
      "MISSING_CHANNEL",
      "MISSING_CHANNEL",
      "INVALID_OPTION",
      "INVALID_OPTION",
    ]);
  });

  it("combines the rows of a country, however it is written", async () => {
    const option = await build(rows);
    expect(find(option, "Spain")).toMatchObject({ value: 40, channels: { location: "ES" } });
    expect(option.visualMap).toMatchObject({ show: true, min: 0, max: 40 });
    expect(find(await build(rows, { aggregate: "avg" }), "Spain").value).toBe(20);
    expect(find(await build(rows, { aggregate: "count" }), "Spain").value).toBe(2);
    const svg = draw(option);
    expect(svg).toContain(`>${num(40)}<`);
    expect(svg).not.toContain("NaN");
  });

  it("tells a country without data from one with zero", async () => {
    const option = await build(rows, { colorScale: { min: "#ffffff", max: "#000000" } });
    expect(find(option, "Brazil")).toMatchObject({ value: 0, itemStyle: { areaColor: "#ffffff" } });
    expect(find(option, "Brazil").itemStyle.decal).toBeUndefined();
    for (const name of ["France", "Chad"]) {
      expect(find(option, name).value).toBeNull();
      expect(find(option, name).channels).toBeUndefined();
      expect(find(option, name).itemStyle.decal).toBeDefined();
    }
    expect(option.tooltip.valueFormatter(Number.NaN)).toBe("No data");
    expect(option.tooltip.valueFormatter(0)).toBe(num(0));
    expect(draw(option)).toContain("<pattern");
  });

  it("leaves room for the legend, and draws a map where nothing matched", async () => {
    const right = await build(rows, { legend: { position: "right" } });
    expect(right.series[0]).toMatchObject({ top: 0, right: 64 });
    const none = await build([{ country: "Atlantis", sales: 1 }], { legend: { show: false } });
    expect(none.series[0]).toMatchObject({ top: 0, right: 0 });
    expect(draw(none)).not.toMatch(/NaN|Infinity/);
  });

  it("lists what is not on the map, and sets the raw value of a clicked country", async () => {
    const picked = view(
      { ...map, interactions: { click: { variable: "picked", channel: "location" } } },
      rows,
    );
    expect(await screen.findByText("4 not on the map")).toBeTruthy();
    expect([...document.querySelectorAll("details li")].map((li) => li.textContent)).toEqual([
      "Atlantis",
      "{b}",
      "(Blank)",
      "constructor",
    ]);
    act(() => chart.onClick?.({ name: "Chad", data: find(chart.option, "Chad") }));
    expect(picked).toEqual([]);
    act(() => chart.onClick?.({ name: "Spain", data: find(chart.option, "Spain") }));
    expect(picked).toEqual(["ES"]);
    expect(find(chart.option, "Spain").itemStyle.opacity).toBe(1);
    expect(find(chart.option, "Brazil").itemStyle.opacity).toBe(DIMMED);
    expect(find(chart.option, "Chad").itemStyle.opacity).toBeUndefined();
  });

  it("shortens a long list of unmatched values", async () => {
    view(
      map,
      Array.from({ length: 60 }, (_, i) => ({ country: `Place ${i}`, sales: 1 })),
    );
    expect(await screen.findByText("60 not on the map")).toBeTruthy();
    expect(screen.getAllByRole("listitem", { hidden: true })).toHaveLength(51);
    expect(screen.getByText("10 more")).toBeTruthy();
  });

  it("uses the maps a host adds, by name only", async () => {
    const renderers = {
      ...builtinRenderers,
      ...mapRenderers({ ...builtinMaps, provinces: async () => provinces }),
    };
    const show = (name: string) =>
      view(
        { ...map, options: { map: name } },
        [{ country: "girona", sales: 1 }],
        false,
        undefined,
        renderers,
      );
    show("provinces");
    await screen.findByText("chart");
    expect((chart.option as Built).series[0].data.map((r) => r.value)).toEqual([null, 1]);
    expect(draw(chart.option ?? {})).toContain("<path");
    cleanup();
    for (const name of ["https://example.com/map.json", "toString"]) {
      show(name);
      expect(
        await screen.findByText(`There is no map "${name}". Available: world, provinces.`),
      ).toBeTruthy();
      cleanup();
    }
  });

  it("says why a map could not be loaded", async () => {
    const world = () => Promise.reject(new Error("offline"));
    view(map, rows, false, undefined, { ...builtinRenderers, ...mapRenderers({ world }) });
    expect(await screen.findByText("offline")).toBeTruthy();
  });

  it("says so when there is no data", async () => {
    view(map, rows, true);
    expect(await screen.findByText("No data")).toBeTruthy();
  });
});

describe("candlestick chart", () => {
  const channels = ["open", "high", "low", "close"] as const;
  const candles: Widget = {
    type: "candlestick-chart",
    encoding: {
      date: { field: "day" },
      ...Object.fromEntries(channels.map((c) => [c, { field: c }])),
    },
  };
  const candle = (day: unknown, open: unknown, high: unknown, low: unknown, close: unknown) => ({
    day,
    open,
    high,
    low,
    close,
  });
  const days = [
    candle("2026-03-31", 10, 14, 9, 13),
    candle("2026-03-30", 12, 13, 8, 10),
    candle("2026-04-01", 13, 15, 12, 13),
  ];
  interface Candle {
    value: number[];
    itemStyle?: { opacity: number };
  }
  const read = (option: Record<string, unknown>) =>
    option as unknown as {
      xAxis: { data: string[] };
      tooltip: { valueFormatter: (v: unknown) => string };
      series: [{ data: Candle[]; dimensions: string[] }];
    };
  const build = (rows: Record<string, unknown>[], options: Widget["options"] = {}) =>
    candlestickOption({ ...candles, options }, fromRows(rows), light);
  const day = (y: number, m: number, d: number) =>
    new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(y, m - 1, d));

  it("validates its channels and options", () => {
    const check = (w: Partial<Widget>) =>
      validateWidgetConfig("w", { ...candles, dataset: "d", ...w }, builtinWidgets).map(
        (i) => i.code,
      );
    const options = { candles: { riseColor: "#123456" }, legend: { show: false } };
    expect(check({ options })).toEqual([]);
    expect(check({ encoding: { date: { field: "day" } } })).toEqual(
      Array(4).fill("MISSING_CHANNEL"),
    );
    expect(check({ options: { candles: { riseColor: "red" } } })).toEqual(["INVALID_OPTION"]);
  });

  it("draws one candle per row in the order of the dates", () => {
    const option = read(build(days));
    expect(option.xAxis.data).toEqual([day(2026, 3, 30), day(2026, 3, 31), day(2026, 4, 1)]);
    // ECharts takes open, close, lowest, highest.
    expect(option.series[0].data.map((c) => c.value)).toEqual([
      [0, 12, 10, 8, 13],
      [1, 10, 13, 9, 14],
      [2, 13, 13, 12, 15],
    ]);
    expect(option.series[0].dimensions).toEqual(["date", "open", "close", "low", "high"]);
    expect(option.tooltip.valueFormatter(12.5)).toBe(num(12.5));
    expect(option.tooltip.valueFormatter([])).toBe("");
  });

  it("keeps titles that look like a label template as they are", () => {
    const encoding = { ...candles.encoding, open: { field: "open", title: "{b}" } };
    const option = read(candlestickOption({ ...candles, encoding }, fromRows(days), light));
    expect(option.series[0].dimensions[1]).toBe("{b}");
  });

  it("tells rises from falls by fill, not only by colour", () => {
    const svg = draw(build(days, { candles: { riseColor: "#0000aa", fallColor: "#0000bb" } }));
    expect(svg).toContain(`fill="${light.surface}" stroke="#0000aa"`);
    expect(svg).toContain('fill="#0000bb" stroke="#0000bb"');
  });

  /** Candles of consecutive days that rise and fall in turn. */
  const manyDays = (length: number) =>
    Array.from({ length }, (_, i) => {
      const date = new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
      return i % 2 ? candle(date, 2, 4, 1, 3) : candle(date, 3, 4, 1, 2);
    });

  it("draws hollow and filled bodies for as many candles as fit, and can be drawn twice", () => {
    const count = 108;
    expect([candlesAreThin(count, 600), candlesAreThin(count + 1, 600)]).toEqual([false, true]);
    expect(candlesAreThin(5000, 0)).toBe(false);
    const option = build(manyDays(count));
    for (const svg of [draw(option), draw(option)]) {
      const bodies = [...svg.matchAll(/<path d="M([\d.]+) [\d.]+L([\d.]+) [^"]*Z[^>]*>/g)];
      const of = (color: string) => bodies.filter(([path]) => path.includes(`stroke="${color}"`));
      expect([of("#28675e").length, of("#bf452a").length]).toEqual([54, 54]);
      expect(of("#28675e").every(([path]) => path.includes(`fill="${light.surface}"`))).toBe(true);
      // Wide enough for the surface to show between borders of 1.5px.
      for (const [, left, right] of bodies)
        expect(Math.abs(Number(right) - Number(left))).toBeGreaterThanOrEqual(3);
    }
  });

  it("draws candles too thin for a body alike, and says so", async () => {
    const svg = draw(candlestickOption(candles, fromRows(manyDays(1000)), light, undefined, true));
    expect(svg.split(`stroke="${light.mutedText}"`).length).toBeGreaterThan(1000);
    expect(svg).not.toMatch(/#28675e|#bf452a/);

    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    try {
      view(candles, manyDays(252));
      expect(await screen.findByText(/^Too many candles for this width/)).toBeTruthy();
      expect(screen.queryByText("Rise")).toBeNull();
      cleanup();
      view(candles, days);
      expect(await screen.findByText("Rise")).toBeTruthy();
      expect(screen.queryByText(/^Too many candles/)).toBeNull();
    } finally {
      width.mockRestore();
    }
  });

  it.each(["Pacific/Kiritimati", "America/Los_Angeles"])("keeps dates in %s", (zone) => {
    vi.stubEnv("TZ", zone);
    try {
      const times = ["2026-03-31T00:10", "2026-03-31T23:50"];
      const option = read(build(["2026-03-31", ...times].map((d) => candle(d, 1, 2, 1, 2))));
      const moment = new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
      expect(option.xAxis.data).toEqual([
        day(2026, 3, 31),
        moment.format(new Date(2026, 2, 31, 0, 10)),
        moment.format(new Date(2026, 2, 31, 23, 50)),
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("sets the raw date of a clicked candle and dims the rest", async () => {
    const click = { click: { variable: "picked", channel: "date" } };
    const picked = view({ ...candles, interactions: click }, days, false, "date");
    await screen.findByText("chart");
    const data = () => read(chart.option ?? {}).series[0].data;
    act(() => chart.onClick?.({ name: day(2026, 3, 31), data: data()[1] }));
    expect(picked.at(-1)).toBe("2026-03-31");
    expect(data().map((c) => c.itemStyle?.opacity)).toEqual([DIMMED, undefined, DIMMED]);
  });

  it("explains its fills and counts rows that are no candle", async () => {
    view(candles, [
      ...days,
      candle(null, 1, 2, 1, 2),
      candle("constructor", 1, 2, 1, 2),
      candle("2026-02-30", 1, 2, 1, 2),
      candle("2026-05-01", null, 2, 1, 2),
      candle("2026-05-02", 1, 2, 1.5, 2),
      candle("2026-05-03", 3, 2, 1, 2),
    ]);
    await screen.findByText("chart");
    expect(read(chart.option ?? {}).series[0].data).toHaveLength(3);
    expect(screen.getByText("Rise")).toBeTruthy();
    expect(screen.getByText("Fall")).toBeTruthy();
    expect(screen.getByText("3 rows without a date that can be read")).toBeTruthy();
    expect(screen.getByText("1 row without all four prices")).toBeTruthy();
    expect(screen.getByText("2 rows with prices outside the lowest and highest")).toBeTruthy();
  });

  it("says so when there is no data or nothing to draw", async () => {
    view(candles, days, true);
    expect(await screen.findByText("No data")).toBeTruthy();
    cleanup();
    view({ ...candles, options: { legend: { show: false } } }, [candle(null, 1, 2, 1, 2)]);
    expect(await screen.findByText("No row has a date and four prices to show")).toBeTruthy();
    expect(screen.queryByText("Rise")).toBeNull();
  });
});

describe("histogram", () => {
  const ages: Widget = { type: "histogram", encoding: { value: { field: "age" } } };
  const people = [
    { age: 21, paid: 10 },
    { age: 25, paid: -4 },
    { age: 30, paid: 1 },
    { age: 58, paid: null },
  ];
  const read = (option: Record<string, unknown>) =>
    option as unknown as {
      xAxis: { data: string[] };
      yAxis: { minInterval?: number };
      tooltip: { valueFormatter: (v: unknown) => string };
      series: [{ name: string; data: unknown[]; barCategoryGap: number }];
    };
  const build = (
    rows: Record<string, unknown>[],
    options: Widget["options"] = {},
    encoding: Widget["encoding"] = {},
  ) =>
    read(
      histogramOption(
        { ...ages, options, encoding: { ...ages.encoding, ...encoding } },
        fromRows(rows),
        light,
      ),
    );
  const limits = (pairs: [number, number][], text = num) =>
    pairs.map(([from, to]) => `${text(from)} – ${text(to)}`);

  it("validates its channels and options", () => {
    const check = (w: Partial<Widget>) =>
      validateWidgetConfig("w", { ...ages, dataset: "d", ...w }, builtinWidgets).map((i) => i.code);
    expect(check({ options: { bins: 20, color: "#123456" } })).toEqual([]);
    expect(check({ encoding: {} })).toEqual(["MISSING_CHANNEL"]);
    expect(check({ options: { width: 0 } })).toEqual(["INVALID_OPTION"]);
    expect(check({ options: { bins: 1 } })).toEqual(["INVALID_OPTION"]);
  });

  it("counts rows per range, with touching bars and a zero for each empty range", () => {
    const option = build(people, { width: 10 });
    expect(option.xAxis.data).toEqual(
      limits([
        [20, 30],
        [30, 40],
        [40, 50],
        [50, 60],
      ]),
    );
    expect(option.series[0].data).toEqual([2, 1, 0, 1]);
    expect(option.series[0].barCategoryGap).toBe(0);
    expect(option.yAxis.minInterval).toBe(1);
    expect(build(people, { bins: 2 }).series[0].data).toEqual([3, 1]);
  });

  it("aggregates a measure per range", () => {
    const paid = { measure: { field: "paid", title: "{c}" } };
    const sums = build(people, { width: 10 }, paid).series[0];
    expect([sums.name, sums.data]).toEqual(["{c}", [6, 1, null, null]]);
    expect(build(people, { width: 10, aggregate: "avg" }, paid).series[0].data[0]).toBe(3);
  });

  it("writes limits with the decimals they need, or in the format chosen", () => {
    const small = [{ age: 0.001 }, { age: 0.0035 }];
    const three = (v: number) => formatNumber(v, { decimals: 3 });
    expect(build(small, { width: 0.002 }).xAxis.data).toEqual(
      limits(
        [
          [0, 0.002],
          [0.002, 0.004],
        ],
        three,
      ),
    );
    const percent = build(small, { width: 0.002, xAxis: { format: { style: "percent" } } });
    expect(percent.xAxis.data[0]).toBe(
      limits([[0, 0.002]], (v) => formatNumber(v, { style: "percent", decimals: 1 }))[0],
    );
    const compact = build([{ age: 1_200_000 }], {
      width: 1e6,
      xAxis: { format: { style: "compact" } },
    });
    expect(compact.xAxis.data).toEqual(
      limits([[1e6, 2e6]], (v) => formatNumber(v, { style: "compact" })),
    );
  });

  it("draws negative numbers and a field called constructor", () => {
    const rows = [{ constructor: -15 }, { constructor: -1 }, { constructor: 3 }];
    const widget = { ...ages, encoding: { value: { field: "constructor" } } };
    const option = histogramOption({ ...widget, options: { width: 10 } }, fromRows(rows), light);
    expect(read(option).series[0].data).toEqual([1, 1, 1]);
    const svg = draw(option);
    const bars = [...svg.matchAll(/<path d="M([\d.]+) [\d.]+l([\d.]+) [^"]*Z" fill="#bf452a"/g)];
    expect(bars).toHaveLength(3);
    // Each bar starts where the last one ends, give or take the hairline.
    for (const [i, bar] of bars.slice(1).entries())
      expect(Number(bar[1]) - Number(bars[i]?.[1]) - Number(bars[i]?.[2])).toBeLessThan(1.5);
    expect(svg).toContain(`${num(-20)} – ${num(-10)}`);
  });

  it("leaves the line between bars out when they are too thin for it", () => {
    const border = (count: number) => {
      const rows = Array.from({ length: count }, (_, age) => ({ age }));
      const option = histogramOption({ ...ages, options: { width: 1 } }, fromRows(rows), light);
      return (option.series as [{ itemStyle: { borderWidth: number } }])[0].itemStyle.borderWidth;
    };
    expect([border(100), border(101)]).toEqual([0.5, 0]);
  });

  it("shows no data for a source without rows or fields", () => {
    const empty = { fields: [], columns: {}, rowCount: 0 };
    const Renderer = builtinRenderers.histogram as ComponentType<WidgetRendererProps>;
    render(<Renderer id="w" widget={ages} frame={empty} theme={light} />);
    expect(screen.getByText("No data")).toBeTruthy();
  });

  it("counts rows without a number under the chart and leaves clicks out", async () => {
    const click = { click: { variable: "picked", channel: "value" } };
    view({ ...ages, interactions: click }, [...people, { age: null }, { age: "old" }]);
    await screen.findByText("chart");
    expect(screen.getByText("2 rows without a number")).toBeTruthy();
    expect(screen.queryByText(/row limit/)).toBeNull();
    expect(chart.onClick).toBeUndefined();
  });

  it("says so when there is no data, no number or too narrow a width", async () => {
    view(ages, people, true);
    expect(await screen.findByText("No data")).toBeTruthy();
    cleanup();
    view(ages, [{ age: null }]);
    expect(await screen.findByText("No row has a number to show")).toBeTruthy();
    cleanup();
    view({ ...ages, options: { width: 0.0001 } }, people);
    expect(await screen.findByText(/Ranges of width 0.0001 are too narrow/)).toBeTruthy();
  });
});

describe("waterfall chart", () => {
  const waterfall: Widget = {
    type: "waterfall-chart",
    encoding: { category: { field: "step" }, value: { field: "amount" } },
  };
  interface Bar {
    value: number | null;
    channels: Record<string, string>;
    itemStyle: { color: string; borderColor: string; opacity?: number; decal?: object };
    label: { show: boolean };
  }
  interface Part {
    data: Bar[];
    label: { formatter: (p: { dataIndex: number }) => string };
  }
  const read = (option: Record<string, unknown>) =>
    option as unknown as {
      xAxis: { data: string[] };
      tooltip: { valueFormatter: (v: unknown) => string };
      series: [{ name: string; data: [number, number, number | null, number][] }, Part, Part];
    };
  const rowsOf = (entries: [unknown, unknown][]) =>
    entries.map(([step, amount]) => ({ step, amount }));
  const build = (entries: [unknown, unknown][], options: Widget["options"] = {}) =>
    read(waterfallOption({ ...waterfall, options }, fromRows(rowsOf(entries)), light));
  /** Where each bar is drawn, from the parts ECharts stacks: [lowest, highest]. */
  const spans = (option: ReturnType<typeof read>) => {
    const [base, above, below] = option.series;
    return base.data.map(([, start], i) => {
      const [up, down] = [above.data[i]?.value ?? 0, below.data[i]?.value ?? 0];
      // ECharts piles what is above zero upwards and what is below it downwards.
      const ends = up ? [Math.max(start, 0), Math.max(start, 0) + up] : [];
      if (down) ends.push(Math.min(start, 0), Math.min(start, 0) + down);
      return [Math.min(...ends), Math.max(...ends)];
    });
  };

  it("validates its channels and options", () => {
    const check = (w: Partial<Widget>) =>
      validateWidgetConfig("w", { ...waterfall, dataset: "d", ...w }, builtinWidgets).map(
        (i) => i.code,
      );
    const options = { total: { label: "Net" }, bars: { riseColor: "#123456" } };
    expect(check({ options })).toEqual([]);
    expect(check({ encoding: { category: { field: "step" } } })).toEqual(["MISSING_CHANNEL"]);
    expect(check({ options: { total: true } })).toEqual(["INVALID_OPTION"]);
  });

  it("starts each bar where the last one ended, in data order, and ends with the total", () => {
    const option = build([
      ["Sales", 100],
      ["Costs", -30],
      ["Grants", 20],
    ]);
    expect(option.xAxis.data).toEqual(["Sales", "Costs", "Grants", "Total"]);
    expect(spans(option)).toEqual([
      [0, 100],
      [70, 100],
      [70, 90],
      [0, 90],
    ]);
    expect(option.series[0].data.map((d) => d.slice(2))).toEqual([
      [100, 100],
      [-30, 70],
      [20, 90],
      [null, 90],
    ]);
  });

  it("crosses zero and reaches a negative total", () => {
    const option = build([
      ["a", 50],
      ["b", -120],
      ["c", -60],
      ["d", 200],
      ["e", -150],
    ]);
    const [, above, below] = option.series;
    expect(spans(option)).toEqual([
      [0, 50],
      [-70, 50],
      [-130, -70],
      [-130, 70],
      [-80, 70],
      [-80, 0],
    ]);
    expect(above.data.map((b) => b.value)).toEqual([50, 50, 0, 70, 70, 0]);
    expect(below.data.map((b) => b.value)).toEqual([0, -70, -60, -130, -80, -80]);
  });

  it("sums the rows of one step and keeps a step without a number, without a bar", () => {
    const option = build([
      ["a", 10],
      ["b", null],
      ["a", 5],
      ["c", "7"],
      ["d", 0],
      [null, -3],
    ]);
    expect(option.xAxis.data).toEqual(["a", "b", "c", "d", "(None)", "Total"]);
    expect(option.series[1].data.map((b) => b.value)).toEqual([15, null, null, 0, 3, 12]);
    expect(option.series[0].data.map((d) => d[2])).toEqual([15, null, null, 0, -3, null]);
    expect(option.tooltip.valueFormatter(Number.NaN)).toBe("—");
    expect(option.tooltip.valueFormatter([])).toBe("");
  });

  it("ends at zero when decimals cancel out, not just beside it", () => {
    const decimals: [string, number][] = [
      ["a", 0.1],
      ["b", 0.2],
      ["c", -0.3],
    ];
    expect(build(decimals).series[0].data.at(-1)?.[3]).toBe(0);

    // The same inside one step, alone or after others.
    const refunds: [string, number][] = [
      ["r", 0.3],
      ["r", -0.1],
      ["r", -0.2],
    ];
    expect(build(refunds).series[0].data.map((d) => d.slice(2))).toEqual([
      [0, 0],
      [null, 0],
    ]);
    const after = build([["a", 5], ...refunds], { dataLabels: { show: true } });
    expect(after.series[0].data[1]?.slice(2)).toEqual([0, 5]);
    expect(after.series[1].label.formatter({ dataIndex: 1 })).toBe(num(0));
    // A small step beside a large balance is still a change.
    const small = build([
      ["a", 1e10],
      ["b", 0.001],
    ]);
    expect(small.series[0].data[1]?.[2]).toBe(0.001);
  });

  it("draws each bar from where the last one ended", () => {
    const bars = { riseColor: "#0000aa", fallColor: "#0000ab", totalColor: "#0000ac" };
    const svg = draw(
      build(
        [
          ["a", 50],
          ["b", -120],
          ["c", -60],
          ["d", 100],
        ],
        { bars },
      ) as unknown as Record<string, unknown>,
    );
    // Top and bottom of each bar with its line, which is drawn inside it. One that crosses zero is two boxes.
    const ends: number[][] = [];
    for (const [, y, height, line, index] of svg.matchAll(
      /<path d="M[\d.]+ ([\d.]+)l[\d.]+ 0l0 (-?[\d.]+)[^>]*?fill="#[^"]+"( stroke=)?[^>]*?data_index="(\d+)"/g,
    )) {
      const inset = line ? 0.75 : 0;
      const [a, b] = [Number(y), Number(y) + Number(height)];
      const box = a === b ? [] : [Math.max(a, b) + inset, Math.min(a, b) - inset];
      ends[Number(index)] = [...(ends[Number(index)] ?? []), ...box];
    }
    const drawn = ends.map((ys) => [Math.max(...ys), Math.min(...ys)]);
    const [zero = 0, fifty = 0] = drawn[0] ?? [];
    const y = (value: number) => zero - (value * (zero - fifty)) / 50;
    const expected = [
      [0, 50],
      [-70, 50],
      [-130, -70],
      [-130, -30],
      [-30, 0],
    ];
    expect(drawn).toHaveLength(expected.length);
    expected.forEach(([low = 0, high = 0], i) => {
      expect(Math.abs((drawn[i]?.[0] ?? 0) - y(low))).toBeLessThan(0.5);
      expect(Math.abs((drawn[i]?.[1] ?? 0) - y(high))).toBeLessThan(0.5);
    });
  });

  it("shows the change and the running total once, and a zero step in grey, labelled on top", () => {
    const option = build(
      [
        ["a", 0],
        ["b", -4],
      ],
      { dataLabels: { show: true } },
    );
    expect(option.series[0]).toMatchObject({
      dimensions: ["step", "start", "Change", "Running total"],
      encode: { tooltip: [2, 3] },
    });
    const parts = option.series.slice(1) as [Part, Part];
    for (const part of parts) expect(part).toMatchObject({ tooltip: { show: false } });
    expect(parts[0].data[0]?.itemStyle.borderColor).toBe(light.mutedText);
    expect(parts.map((part) => part.data.map((b) => b.label.show))).toEqual([
      [true, false, false],
      [false, true, true],
    ]);
  });

  it("tells rises, falls and the total apart by fill, not only by colour", () => {
    const bars = { riseColor: "#0000aa", fallColor: "#0000ab", totalColor: "#0000ac" };
    const entries: [string, number][] = [
      ["a", 5],
      ["b", -2],
    ];
    const svg = draw(build(entries, { bars }) as unknown as Record<string, unknown>);
    expect(svg).toContain(`fill="${light.surface}" stroke="#0000aa"`);
    expect(svg).toContain('fill="#0000ab" stroke="#0000ab"');
    expect(svg).toContain('fill="#0000ac"');
    expect(svg).toMatch(/<pattern /);
  });

  it("labels rises with a plus and shows text that looks like a template as it is", () => {
    const entries: [string, number][] = [
      ["{c}", 5],
      ["constructor", -7],
    ];
    const option = build(entries, { dataLabels: { show: true }, total: { label: "{b}" } });
    const texts = [0, 1, 2].map((dataIndex) => option.series[1].label.formatter({ dataIndex }));
    expect(texts).toEqual([`+${num(5)}`, num(-7), num(-2)]);
    // One label per bar: on top, or below when the whole bar is under zero.
    const shown = option.series.slice(1) as [Part, Part];
    expect(shown.map((part) => part.data.map((b) => b.label.show))).toEqual([
      [true, true, false],
      [false, false, true],
    ]);
    const svg = draw(option as unknown as Record<string, unknown>);
    for (const name of ["{c}", "constructor", "{b}"]) expect(svg).toContain(`>${name}<`);
  });

  it("sets the clicked step, but nothing from the total", async () => {
    const click = { click: { variable: "picked", channel: "category" } };
    const entries = rowsOf([
      ["a", 5],
      ["b", -2],
    ]);
    const picked = view({ ...waterfall, interactions: click }, entries);
    await screen.findByText("chart");
    const bars = () => read(chart.option ?? {}).series[1].data;
    act(() => chart.onClick?.({ name: "Total", data: bars()[2] }));
    act(() => chart.onClick?.({ name: "b", data: bars()[1] }));
    expect(picked.filter((v) => v !== undefined && v !== null)).toEqual(["b"]);
    expect(bars().map((b) => b.itemStyle.opacity)).toEqual([DIMMED, undefined, undefined]);
  });

  it("explains its fills, counts rows without a number and can leave the total out", async () => {
    view(
      waterfall,
      rowsOf([
        ["a", 5],
        ["b", null],
      ]),
    );
    await screen.findByText("chart");
    for (const key of ["Rise", "Fall", "Total"]) expect(screen.getByText(key)).toBeTruthy();
    expect(screen.getByText("1 row without a number")).toBeTruthy();
    cleanup();
    view({ ...waterfall, options: { total: { show: false } } }, rowsOf([["a", 5]]));
    await screen.findByText("chart");
    expect(screen.queryByText("Total")).toBeNull();
    expect(read(chart.option ?? {}).xAxis.data).toEqual(["a"]);
  });

  it("says so when there is no data or no number", async () => {
    view(waterfall, rowsOf([["a", 5]]), true);
    expect(await screen.findByText("No data")).toBeTruthy();
    cleanup();
    view(waterfall, rowsOf([["a", null]]));
    expect(await screen.findByText("No row has a number to show")).toBeTruthy();
  });
});

describe("box plot", () => {
  const plot: Widget = {
    type: "box-plot",
    encoding: { category: { field: "team" }, value: { field: "days" } },
  };
  interface Item {
    value: unknown[];
    channels: Record<string, string>;
    itemStyle: { opacity: number };
  }
  const read = (option: Record<string, unknown>) =>
    option as unknown as {
      xAxis: { data: string[] };
      yAxis: { scale: boolean };
      tooltip: { valueFormatter: (v: unknown) => string };
      series: [{ name: string; data: Item[] }, { data: Item[] }];
    };
  const rowsOf = (teams: Record<string, unknown[]>) =>
    Object.entries(teams).flatMap(([team, all]) => all.map((days) => ({ team, days })));
  const build = (rows: Record<string, unknown>[], options: Widget["options"] = {}) =>
    read(boxPlotOption({ ...plot, options }, fromRows(rows), light));
  const ends = (all: unknown[]) =>
    build(rowsOf({ a: all })).series[0].data[0]?.value.slice(1, 6) as number[];
  const dots = (all: unknown[]) => build(rowsOf({ a: all })).series[1].data.map((d) => d.value[1]);

  it("validates its channels and options", () => {
    const check = (w: Partial<Widget>) =>
      validateWidgetConfig("w", { ...plot, dataset: "d", ...w }, builtinWidgets).map((i) => i.code);
    expect(check({ options: { color: "#123456", yAxis: { min: 0 } } })).toEqual([]);
    expect(check({ encoding: { value: { field: "days" } } })).toEqual(["MISSING_CHANNEL"]);
    expect(check({ options: { color: "red" } })).toEqual(["INVALID_OPTION"]);
  });

  it("interpolates quartiles and stops whiskers at 1.5 times the height of the box", () => {
    // Checked against percentile_cont in PostgreSQL.
    expect(ends([10, 2, 3, 1, 5, 4, 7, 6, 9, 8])).toEqual([1, 3.25, 5.5, 7.75, 10]);
    expect(ends([1, 2, 3, 4, 100])).toEqual([1, 2, 3, 4, 4]);
    expect(dots([1, 2, 3, 4, 100])).toEqual([100]);
    // 7 is exactly at the limit of 4 + 1.5 × 2, so it is no outlier.
    expect(ends([1, 2, 3, 4, 7])).toEqual([1, 2, 3, 4, 7]);
    expect(dots([1, 2, 3, 4, 7])).toEqual([]);
    expect(ends([-9, -5, -5, -50])).toEqual([-19.25, -19.25, -7, -5, -5]);
    expect(dots([-9, -5, -5, -50])).toEqual([-50]);
    // Below the box the same: -1 is at the limit of 2 - 1.5 × 2. Just beyond it is an outlier.
    expect(ends([-1, 2, 3, 4, 5])).toEqual([-1, 2, 3, 4, 5]);
    expect(dots([-1, 2, 3, 4, 5])).toEqual([]);
    expect([dots([-1.01, 2, 3, 4, 5]), dots([1, 2, 3, 4, 7.01])]).toEqual([[-1.01], [7.01]]);
    // The upper whisker does not end inside the box either.
    expect(ends([9, 5, 5, 50])).toEqual([5, 5, 7, 19.25, 19.25]);
  });

  it("keeps a decimal value exactly at the limit inside", () => {
    for (const all of [
      [0, 1.3, 2.6, 3.9, 7.8],
      [0.1, 0.3, 0.5, 0.7, 1.3],
      [-7.8, -3.9, -2.6, -1.3, 0],
    ]) {
      expect(dots(all)).toEqual([]);
      expect(ends(all)).toEqual(all);
    }
  });

  it("draws a flat box for one value or equal ones", () => {
    expect(ends([7])).toEqual([7, 7, 7, 7, 7]);
    expect(ends([3, 3, 3])).toEqual([3, 3, 3, 3, 3]);
    expect([dots([7]), dots([3, 3, 3])]).toEqual([[], []]);
  });

  it("keeps categories in data order, and the place of one without numbers", () => {
    const option = build(
      rowsOf({ "{c}": [1, 2], constructor: [null, "3", Number.POSITIVE_INFINITY], z: [5] }),
    );
    expect(option.xAxis.data).toEqual(["{c}", "constructor", "z"]);
    expect(option.series[0].data.map((d) => d.value[0])).toEqual([0, 2]);
    const svg = draw(option as unknown as Record<string, unknown>);
    for (const name of ["{c}", "constructor", "z"]) expect(svg).toContain(`>${name}<`);
  });

  it("counts rows and outliers in the tooltip, in the reader's number format", () => {
    const option = build(rowsOf({ a: [1, 2, 3, 4, 100, 110], b: [1, 2, 3, 4, -90] }), {
      yAxis: { format: { style: "currency", currency: "EUR" } },
    });
    const euros = (v: number) => formatNumber(v, { style: "currency", currency: "EUR" });
    const last = option.series[0].data.map((d) => d.value.slice(6));
    expect(last).toEqual([
      [num(0), num(6)],
      [`${num(1)} (${euros(-90)})`, num(5)],
    ]);
    const { valueFormatter } = option.tooltip;
    expect([valueFormatter(2.5), valueFormatter("6"), valueFormatter([])]).toEqual([
      euros(2.5),
      "6",
      "",
    ]);
  });

  it("draws many outliers as few dots, with the furthest ones exact", () => {
    const middle = Array.from({ length: 60_000 }, (_, i) => 50 + (i % 10));
    const high = Array.from({ length: 10_000 }, (_, i) => 100 + i / 100);
    const low = Array.from({ length: 5000 }, (_, i) => -i / 100);
    const option = build(rowsOf({ a: [...middle, ...high, ...low] }));
    const drawn = option.series[1].data.map((d) => d.value[1] as number);
    expect(drawn.length).toBeLessThanOrEqual(201);
    expect([Math.min(...drawn), Math.max(...drawn)]).toEqual([-49.99, 199.99]);
    expect(option.series[0].data[0]?.value[6]).toContain(num(15_000));
    // No gap between dots that the data does not have.
    const heights = drawn.filter((v) => v >= 100).sort((a, b) => a - b);
    for (const [i, v] of heights.slice(1).entries()) expect(v - (heights[i] ?? 0)).toBeLessThan(3);
  });

  it("tells dots apart on the axis chosen, not over a far value beyond it", () => {
    const high = Array.from({ length: 100 }, (_, i) => 30 + i);
    const low = Array.from({ length: 50 }, (_, i) => -30 - i);
    const middle = Array.from({ length: 1000 }, (_, i) => i % 10);
    const rows = rowsOf({ a: [...middle, ...high, ...low, 100_000] });
    const yAxis = { min: -100, max: 150 };
    const drawn = build(rows, { yAxis }).series[1].data.map((d) => d.value[1] as number);
    expect(drawn.length).toBeGreaterThan(100);
    expect(drawn.length).toBeLessThanOrEqual(201);
    expect([Math.min(...drawn), Math.max(...drawn)]).toEqual([-79, 129]);
  });

  it("draws the same outliers with the limits the wrong way round, which only turns the axis", () => {
    const rows = rowsOf({ a: [1, 2, 3, 4, 5, 6, 7, 8, 50, 90, 300] });
    const drawn = (yAxis: { min: number; max: number }) =>
      build(rows, { yAxis }).series[1].data.map((d) => d.value[1]);
    expect(drawn({ min: 0, max: 100 })).toEqual([90]);
    expect(drawn({ min: 100, max: 0 })).toEqual(drawn({ min: 0, max: 100 }));
  });

  it("names each number of the tooltip and fills the box so that its median shows", () => {
    const [box, outliers] = build(rowsOf({ a: [1, 2, 3, 4, 100] }), { color: "#0000aa" }).series;
    const { dimensions, encode, itemStyle } = box as unknown as {
      dimensions: (string | { name: string })[];
      encode: { tooltip: number[] };
      itemStyle: { color: string; borderColor: string };
    };
    const names = dimensions.map((d) => (typeof d === "string" ? d : d.name));
    expect(encode.tooltip.map((i) => [names[i], box.data[0]?.value[i]])).toEqual([
      ["Upper whisker", 4],
      ["Upper quartile", 4],
      ["Median", 3],
      ["Lower quartile", 2],
      ["Lower whisker", 1],
      ["Outliers", `${num(1)} (${num(100)})`],
      ["Rows", num(5)],
    ]);
    expect(itemStyle.borderColor).toBe("#0000aa");
    expect(itemStyle.color).not.toBe("#0000aa");
    expect(outliers).toMatchObject({ tooltip: { show: false } });
  });

  it("draws boxes and dots", () => {
    const option = boxPlotOption(
      { ...plot, options: { color: "#0000aa" } },
      fromRows(rowsOf({ a: [1, 2, 3, 4, 100] })),
      light,
    );
    expect(draw(option).split('stroke="#0000aa"')).toHaveLength(3);
  });

  it("sets the clicked category from a box or a dot, and dims the rest", async () => {
    const click = { click: { variable: "picked", channel: "category" } };
    const picked = view(
      { ...plot, interactions: click },
      rowsOf({ a: [1, 2, 3, 4, 100], b: [1, 2] }),
    );
    await screen.findByText("chart");
    const option = () => read(chart.option ?? {});
    act(() => chart.onClick?.({ data: option().series[1].data[0] }));
    expect(picked.at(-1)).toBe("a");
    expect(option().series[0].data.map((d) => d.itemStyle.opacity)).toEqual([1, DIMMED]);
    expect(option().series[1].data.map((d) => d.itemStyle.opacity)).toEqual([1]);
    act(() => chart.onClick?.({ data: option().series[0].data[1] }));
    expect(picked.at(-1)).toBe("b");
    expect(option().series[1].data.map((d) => d.itemStyle.opacity)).toEqual([DIMMED]);
  });

  it("counts rows without a number, and says so when there is nothing to draw", async () => {
    view(plot, rowsOf({ a: [1, null], b: ["x"] }));
    await screen.findByText("chart");
    expect(screen.getByText("2 rows without a number")).toBeTruthy();
    cleanup();
    view(plot, rowsOf({ a: [1] }), true);
    expect(await screen.findByText("No data")).toBeTruthy();
    cleanup();
    view(plot, rowsOf({ a: [null] }));
    expect(await screen.findByText("No row has a number to show")).toBeTruthy();
  });
});

describe("charts that need every row", () => {
  const widgets: Widget[] = [
    { type: "histogram", encoding: { value: { field: "age" } } },
    { type: "waterfall-chart", encoding: { category: { field: "team" }, value: { field: "age" } } },
    { type: "box-plot", encoding: { category: { field: "team" }, value: { field: "age" } } },
    { type: "sunburst", encoding: { category: { field: "team" }, value: { field: "age" } } },
    { type: "treemap", encoding: { category: { field: "team" }, value: { field: "age" } } },
    {
      type: "sankey",
      encoding: { from: { field: "team" }, to: { field: "site" }, value: { field: "age" } },
    },
  ];
  it.each(widgets)(
    "$type: says so when the row limit cut the data, even if the provider only reports it",
    async (widget) => {
      const dash = createDashboard();
      dash.transaction([
        { type: "source.add", payload: { id: "mem", adapter: "memory" } },
        { type: "dataset.add", payload: { id: "d", source: "mem" } },
        { type: "widget.add", payload: { id: "w", ...widget, dataset: "d" } },
      ]);
      const provider = {
        runDataset: async () => ({
          ok: true as const,
          frame: fromRows([{ team: "a", site: "b", age: 3 }]),
          truncated: true,
        }),
      };
      render(<DashboardViewer document={dash.document} provider={provider} />);
      expect(await screen.findByText(/^The row limit was reached/)).toBeTruthy();
    },
  );
});

describe("charts with more to draw than can be told apart", () => {
  const COUNT = 1500;
  const DRAWN = 1000;
  /** Amounts from 1 to COUNT, not in order. */
  const rows = Array.from({ length: COUNT }, (_, i) => ({
    id: `ID-${i}`,
    group: "g",
    amount: ((i * 7) % COUNT) + 1,
  }));
  const whole = (COUNT * (COUNT + 1)) / 2;
  const frame = fromRows(rows);
  const parts = { category: { field: "id" }, value: { field: "amount" } };
  const xy = { x: { field: "group" }, y: { field: "amount" }, series: { field: "id" } };
  const radar = {
    series: { field: "id" },
    value: { field: "amount" },
    value2: { field: "amount" },
    value3: { field: "amount" },
  };
  type Series = { data: Record<string, unknown>[] }[];
  const seriesOf = (option: Record<string, unknown>) => option.series as Series;

  it.each([
    ["box-plot", parts, "categories", "the first", ""],
    ["waterfall-chart", parts, "steps", "the first", ", and the others as one"],
    ["funnel-chart", parts, "stages", "the first", ""],
    ["pie-chart", parts, "slices", "the largest", ", and the others as one"],
    ["treemap", parts, "parts", "the largest", ", and the others together"],
    ["sunburst", parts, "parts", "the largest", ", and the others together"],
    ["radar-chart", radar, "series", "the first", ""],
    ["bar-chart", xy, "series", "the first", ""],
    ["line-chart", xy, "series", "the first", ""],
    ["area-chart", xy, "series", "the first", ""],
    ["scatter-chart", { ...xy, x: { field: "amount" } }, "series", "the first", ""],
  ])("%s: draws some and says so", async (type, encoding, what, which, rest) => {
    view({ type, encoding }, rows);
    const note = `Too many ${what} to draw: these are ${which} ${DRAWN} of ${COUNT}${rest}`;
    expect(await screen.findByText(note)).toBeTruthy();
    const series = seriesOf(chart.option ?? {});
    // A waterfall has its total too.
    const more = type === "waterfall-chart" ? 2 : rest ? 1 : 0;
    expect("x" in encoding ? series : series[0]?.data).toHaveLength(DRAWN + more);
  });

  it("says nothing when everything is drawn", async () => {
    view({ type: "box-plot", encoding: parts }, rows.slice(0, DRAWN));
    await screen.findByText("chart");
    expect(screen.queryByText(/Too many/)).toBeNull();
  });

  it("keeps the total of a pie and of a waterfall", () => {
    const [pie] = seriesOf(pieOption({ type: "pie-chart", encoding: parts }, frame, light));
    const amounts = pie?.data.map((d) => d.value as number) ?? [];
    expect(amounts.reduce((a, b) => a + b, 0)).toBe(whole);
    // The largest are drawn: 501 to 1500.
    expect(Math.min(...amounts)).toBe(501);
    expect(pie?.data.at(-1)).toMatchObject({ name: "500 more", value: 125_250 });
    expect(pie?.data.at(-1)?.channels).toEqual({});

    const picked = { channel: "category", isSelected: (text: string) => text === "ID-5" };
    const [dim] = seriesOf(pieOption({ type: "pie-chart", encoding: parts }, frame, light, picked));
    expect(dim?.data.at(-1)).toMatchObject({ itemStyle: { opacity: DIMMED } });

    const option = waterfallOption({ type: "waterfall-chart", encoding: parts }, frame, light);
    const [base, up] = option.series as [{ data: number[][] }, Series[number]];
    const shown = rows.slice(0, DRAWN).reduce((sum, r) => sum + r.amount, 0);
    expect((option.xAxis as { data: string[] }).data.slice(-2)).toEqual(["500 more", "Total"]);
    expect(base.data.at(-2)).toEqual([DRAWN, shown, whole - shown, whole]);
    expect(up.data.at(-2)).toMatchObject({ value: whole - shown });
    expect(up.data.at(-2)?.channels).toEqual({});
    expect(up.data.at(-3)).toMatchObject({ channels: { category: `ID-${DRAWN - 1}` } });
  });

  it("keeps the largest slices when some numbers are not finite", () => {
    const odd = rows.flatMap((r, i) =>
      i % 100 ? [r] : [r, { id: `NaN-${i}`, group: "g", amount: Number.NaN }],
    );
    const option = pieOption({ type: "pie-chart", encoding: parts }, fromRows(odd), light);
    const amounts = seriesOf(option)[0]?.data.map((d) => d.value as number) ?? [];
    expect([amounts.length, Math.min(...amounts)]).toEqual([DRAWN + 1, 501]);
  });

  it("leaves the step of the others empty when none of them has a number", () => {
    const few = rows.map((r, i) => ({ ...r, amount: i < DRAWN ? 1 : null }));
    const option = waterfallOption(
      { type: "waterfall-chart", encoding: parts },
      fromRows(few),
      light,
    );
    expect((option.series as Series)[1]?.data.at(-2)?.value).toBeNull();
  });

  interface Node {
    name: string;
    value?: number;
    channels: Record<string, string>;
    itemStyle: { color: string };
    children?: Node[];
  }
  const builders = [
    ["treemap", treemapOption],
    ["sunburst", sunburstOption],
  ] as const;
  const build = (make: (typeof builders)[number][1], data: Record<string, unknown>[]) => {
    const encoding = { ...parts, detail: { field: "product" } };
    const option = make({ type: "w", encoding }, fromRows(data), light);
    return (option.series as [{ data: Node[] }])[0].data;
  };
  const total = (node: Node): number =>
    node.children?.length
      ? node.children.reduce((sum, child) => sum + total(child), 0)
      : (node.value ?? 0);

  it.each(builders)("%s: merges the small parts of each group", (_, make) => {
    const of = (id: string, count: number, amount: number) =>
      Array.from({ length: count }, (_, i) => ({ id, product: `${id}${i}`, amount }));
    const drawn = build(make, [
      ...of("small", 3, 1),
      ...of("big", 1, 1001),
      ...of("mixed", 1, 1000),
      ...of("mixed", 1100, 10),
      ...of("last", 2, 2),
    ]);
    // "mixed0" is there twice: 1010. Then 998 of its equal parts, in the order of the data.
    expect(drawn.map((d) => [d.name, total(d)])).toEqual([
      ["big", 1001],
      ["mixed", 12_000],
      ["5 more", 7],
    ]);
    const [big, mixed, others] = drawn;
    expect(big?.itemStyle.color).toBe(light.palette[1]);
    expect(others).toMatchObject({ itemStyle: { color: light.mutedText } });
    expect(others?.channels).toEqual({});
    expect(mixed?.children).toHaveLength(1000);
    expect(mixed?.children?.at(-1)).toMatchObject({ name: "mixed › 101 more", value: 1010 });
    // A click sets the group, if that is what it sets, and never the part.
    expect(mixed?.children?.at(-1)?.channels).toEqual({ category: "mixed" });
  });

  it.each(builders)("%s: merges what ends in a group too small to draw", (_, make) => {
    const drawn = build(make, [
      { id: "g", product: "large", amount: 5000 },
      { id: "g", product: null, amount: 0.5 },
      ...rows.map((r) => ({ ...r, product: "p" })),
    ]);
    expect(drawn[0]?.children?.map((c) => [c.name, c.value])).toEqual([
      ["g › large", 5000],
      ["g › 1 more", 0.5],
    ]);
    expect(drawn.reduce((sum, d) => sum + total(d), 0)).toBe(whole + 5000.5);
  });

  it.each(builders)("%s: draws 1000 parts as they are, and merges from 1001", (_, make) => {
    const names = (count: number) =>
      build(
        make,
        rows.slice(0, count).map((r) => ({ ...r, product: "p" })),
      ).map((d) => d.name);
    expect(names(1000)).toEqual(rows.slice(0, 1000).map((r) => r.id));
    expect(names(1001)).toHaveLength(1001);
    expect(names(1001).at(-1)).toBe("1 more");
  });

  it("limits the groups of a pin map", async () => {
    const pins = rows.map((r) => ({ ...r, lat: 40, lon: 3 }));
    const encoding = {
      latitude: { field: "lat" },
      longitude: { field: "lon" },
      series: { field: "id" },
    };
    view({ type: "pin-map", encoding }, pins);
    const note = `Too many groups to draw: these are the first ${DRAWN} of ${COUNT}`;
    expect(await screen.findByText(note)).toBeTruthy();
    expect(seriesOf(chart.option ?? {})).toHaveLength(DRAWN);
  });

  it("counts labels and slices, not raw values or categories without a number", async () => {
    const some = rows.slice(0, DRAWN);
    view({ type: "pie-chart", encoding: parts }, [...some, { id: "none", amount: null }]);
    await screen.findByText("chart");
    expect(screen.queryByText(/Too many/)).toBeNull();
    cleanup();
    // The number 7 and the text "7" are one category.
    const pairs = some.flatMap((r, i) => [
      { ...r, id: i },
      { ...r, id: `${i}` },
    ]);
    view({ type: "funnel-chart", encoding: parts }, pairs);
    await screen.findByText("chart");
    expect(screen.queryByText(/Too many/)).toBeNull();
  });
});

describe("pie chart", () => {
  it("keeps its labels when a map has loaded the layout that hides them", () => {
    const pie = {
      type: "pie-chart",
      encoding: { category: { field: "c" }, value: { field: "v" } },
    };
    const option = pieOption(pie, fromRows([{ c: "a", v: 1 }]), light);
    expect(option.series).toMatchObject([{ labelLayout: { hideOverlap: false } }]);
  });
});

describe("pin map", () => {
  const pin = {
    type: "pin-map",
    encoding: {
      latitude: { field: "lat" },
      longitude: { field: "lon" },
      label: { field: "shop" },
      series: { field: "kind" },
      size: { field: "sales" },
    },
  };
  const bare = { latitude: { field: "lat" }, longitude: { field: "lon" } };
  const rows = [
    { shop: "Madrid", kind: "Shop", lat: "40.4", lon: " -3.7 ", sales: 25 },
    { shop: "constructor", kind: "{b}", lat: 48.9, lon: 2.3, sales: 100 },
    { shop: null, kind: "toString", lat: 0, lon: 10, sales: null },
    { shop: "{c}", kind: "Shop", lat: -30, lon: 130, sales: -5 },
  ];
  interface Pin {
    name: string;
    value: number[];
    symbolSize?: number;
    channels: Record<string, string>;
    itemStyle: { opacity: number };
  }
  interface Built extends Record<string, unknown> {
    legend: { show: boolean };
    geo: { top: number; left: number };
    tooltip: { valueFormatter: (value: unknown) => string };
    series: { name: string; data: Pin[]; itemStyle: { color: string } }[];
  }
  const world = () => loadMap(builtinMaps.world as () => Promise<MapData>);
  const build = async (data: Record<string, unknown>[], widget: Partial<Widget> = {}) =>
    pinMapOption({ ...pin, ...widget }, fromRows(data), light, await world()) as Built;
  const pins = (option: unknown) => (option as Built).series.flatMap((s) => s.data);
  const find = (option: unknown, name: string) => pins(option).find((p) => p.name === name) as Pin;

  it("validates its channels and options", () => {
    const bad = validateWidgetConfig(
      "m",
      { type: "pin-map", dataset: "d", options: { tiles: "https://example.com" } },
      builtinWidgets,
    );
    expect(bad.map((i) => i.code)).toEqual([
      "MISSING_CHANNEL",
      "MISSING_CHANNEL",
      "INVALID_OPTION",
    ]);
  });

  it("draws a pin per row, its area from the size and its colour from the legend", async () => {
    const option = await build(rows, { options: { labels: { show: true } } });
    expect(option.series.map((s) => s.name)).toEqual(["Shop", "{b}", "toString"]);
    expect(new Set(option.series.map((s) => s.itemStyle.color)).size).toBe(3);
    expect(find(option, "Madrid")).toMatchObject({
      value: [-3.7, 40.4, 25],
      symbolSize: 15,
      channels: { series: "Shop", label: "Madrid" },
    });
    expect(find(option, "constructor").symbolSize).toBe(30);
    // No size and a negative one stay visible; a missing size is not a zero.
    expect(find(option, "{c}").symbolSize).toBe(4);
    expect(find(option, "(None)").symbolSize).toBe(4);
    expect(option.tooltip.valueFormatter(Number.NaN)).toBe(formatNumber(null));
    const svg = draw(option);
    for (const text of ["Madrid", "constructor", "(None)", "{c}", "{b}"])
      expect(svg).toContain(`>${text}<`);
    expect(svg).not.toMatch(/NaN|Infinity/);
  });

  it("puts larger pins under smaller ones", async () => {
    const shops = [1, 9, 4].map((sales, i) => ({ shop: `s${i}`, lat: i, lon: i, sales }));
    const option = await build(shops, { encoding: { ...bare, size: { field: "sales" } } });
    expect(pins(option).map((p) => p.value[2])).toEqual([9, 4, 1]);
  });

  it("reads sizes written as text, and draws pins small when no size is positive", async () => {
    const size = (sales: unknown[]) =>
      build(sales.map((s, i) => ({ lat: i, lon: i, sales: s }))).then((o) =>
        pins(o).map((p) => p.symbolSize),
      );
    expect(await size(["100", "n/a", "25"])).toEqual([30, 15, 4]);
    expect(await size([0, 0])).toEqual([4, 4]);
  });

  it("writes labels at the east end of the map on the left", async () => {
    const option = await build([
      { shop: "Auckland", lat: -36.8, lon: 174.8 },
      { shop: "Madrid", lat: 40.4, lon: -3.7 },
    ]);
    expect(find(option, "Auckland")).toMatchObject({ label: { position: "left" } });
    expect(find(option, "Madrid")).not.toHaveProperty("label");
  });

  it("needs only coordinates, which then name the pins", async () => {
    const option = await build(rows, {
      encoding: bare,
      options: { points: { size: 6 }, legend: { show: true } },
    });
    expect(option.legend.show).toBe(false);
    expect(option.geo.top).toBe(0);
    expect(pins(option).map((p) => p.name)).toContain("40.4, -3.7");
    expect(pins(option)[0]).toMatchObject({ value: [-3.7, 40.4], channels: {} });
    const drawn = await build(rows, { options: { legend: { position: "left" } } });
    expect(drawn.geo).toMatchObject({ top: 0, left: 64 });
  });

  it("counts bad coordinates and places off the map, and never draws them at 0, 0", async () => {
    const bad = [
      { lat: null, lon: 2 },
      { lat: 41, lon: "" },
      { lat: "  ", lon: "  " },
      { lat: "41,4", lon: 2 },
      { lat: "north", lon: 2 },
      { lat: 91, lon: 2 },
      { lat: 41, lon: -180.5 },
      { lat: true, lon: 2 },
    ];
    const data = [...bad, { lat: -89, lon: 0 }, { lat: 0, lon: 0 }];
    const map = await world();
    expect(locatePins(pin, fromRows(data), map)).toEqual({
      pins: [{ row: 9, lon: 0, lat: 0 }],
      invalid: bad.length,
      outside: 1,
    });
    view({ ...pin, encoding: bare }, data);
    expect(await screen.findByText("8 rows without valid coordinates")).toBeTruthy();
    expect(screen.getByText("1 row outside the map")).toBeTruthy();
    expect(pins(chart.option)).toHaveLength(1);
  });

  it("draws the map when no row can be placed", async () => {
    expect(draw(await build([{ lat: null, lon: null }]))).not.toMatch(/NaN|Infinity/);
    view(pin, rows, true);
    expect(await screen.findByText("No data")).toBeTruthy();
  });

  it("sets the raw value of a clicked pin and dims the others", async () => {
    const click = { variable: "picked", channel: "label" };
    const picked = view({ ...pin, interactions: { click } }, rows);
    await screen.findByText("chart");
    act(() => chart.onClick?.({ name: "x", data: find(chart.option, "constructor") }));
    expect(picked).toEqual(["constructor"]);
    expect(find(chart.option, "constructor").itemStyle.opacity).toBe(0.8);
    expect(find(chart.option, "Madrid").itemStyle.opacity).toBeCloseTo(0.8 * DIMMED);
  });

  it("uses the maps a host adds", async () => {
    const renderers = { ...builtinRenderers, ...mapRenderers({ world: async () => provinces }) };
    view(pin, rows, false, undefined, renderers);
    expect(await screen.findByText(/outside the map/)).toBeTruthy();
  });

  it("places thousands of pins", async () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ lat: i % 60, lon: i % 170, sales: i }));
    const option = await build(many);
    expect(pins(option)).toHaveLength(5000);
    expect(draw(option).match(/<path/g)?.length).toBeGreaterThan(5000);
  });
});

describe("map zoom", () => {
  const rows = [
    { shop: "Madrid", kind: "Shop", lat: 40, lon: -4, sales: 25 },
    { shop: "Paris", kind: "Depot", lat: 49, lon: 2, sales: 1000 },
    { shop: "Rome", kind: "Shop", lat: 42, lon: 12, sales: null },
  ];
  const at = { latitude: { field: "lat" }, longitude: { field: "lon" } };
  const pin: Widget = {
    type: "pin-map",
    encoding: { ...at, label: { field: "shop" }, series: { field: "kind" } },
  };
  const geo = () => (chart.view as { geo: [{ zoom: number; center: number[] | null }] }).geo[0];
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const places = () =>
    [...document.querySelectorAll(".tauler-hidden li")].map((li) => li.textContent);

  it("zooms and moves with buttons, and shows the whole map again", async () => {
    view(pin, rows);
    const out = await screen.findByRole("button", { name: "Zoom out" });
    expect(out.getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByRole("button", { name: "Move left" })).toBeNull();
    press("Zoom out");
    expect(geo().zoom).toBe(1);

    press("Zoom in");
    expect(geo().zoom).toBe(2);
    const [lon = 0, lat = 0] = geo().center ?? [];
    press("Move right");
    press("Move up");
    expect(geo().center?.[0]).toBeCloseTo(lon + 45, 0);
    expect(geo().center?.[1]).toBeGreaterThan(lat);
    for (let i = 0; i < 9; i++) press("Move left");
    expect(geo().center?.[0]).toBeCloseTo(-180, 0);

    for (let i = 0; i < 9; i++) press("Zoom in");
    expect(geo().zoom).toBe(32);
    expect(screen.getByRole("button", { name: "Zoom in" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
    for (let i = 0; i < 5; i++) press("Zoom out");
    expect(geo().zoom).toBe(1);
    press("Zoom in");
    expect(geo().center).toEqual([lon, lat]);
  });

  it("zooms region maps, and stays where it is when a click filters", async () => {
    view(
      {
        type: "region-map",
        encoding: { location: { field: "shop" }, value: { field: "sales" } },
        interactions: { click: { variable: "picked", channel: "location" } },
      },
      [{ shop: "ES", sales: 1 }],
    );
    await screen.findByText("chart");
    press("Zoom in");
    const zoom = () => (chart.view as { series: [{ zoom: number }] }).series[0].zoom;
    const { series } = chart.option as { series: [{ data: { name: string }[] }] };
    expect(zoom()).toBe(2);
    expect(draw(chart.option ?? {})).not.toMatch(/NaN|Infinity/);
    const data = series[0].data.find((r) => r.name === "Spain");
    act(() => chart.onClick?.({ name: "Spain", data }));
    expect(zoom()).toBe(2);
  });

  it("follows a mouse once zoomed in, and leaves touch to the page", async () => {
    view(pin, rows);
    const map = await screen.findByText("chart");
    const dispatchAction = vi.fn();
    const getOption = () => ({ geo: [{ center: [10, 999] }] });
    if (chart.instance) chart.instance.current = { dispatchAction, getOption };
    const drag = (pointerType: string, release = true) => {
      // jsdom has no PointerEvent.
      const send = (target: Element | Window, type: string, clientX: number, buttons = 1) =>
        fireEvent(
          target,
          Object.assign(
            new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 5, buttons }),
            { pointerType },
          ),
        );
      send(map, "pointerdown", 100);
      send(window, "pointermove", 130);
      if (release) send(window, "pointerup", 130);
      send(window, "pointermove", 160, 0);
      send(window, "pointermove", 190);
    };
    drag("mouse");
    press("Zoom in");
    drag("touch");
    expect(dispatchAction).not.toHaveBeenCalled();
    drag("mouse");
    expect(dispatchAction.mock.calls).toEqual([
      [{ type: "geoRoam", componentType: "geo", geoIndex: 0, dx: 30, dy: 0 }],
    ]);
    expect(geo().center?.[0]).toBe(10);
    expect(geo().center?.[1]).toBeLessThan(90);
    // The browser may take the pointer without a pointerup.
    drag("mouse", false);
    expect(dispatchAction).toHaveBeenCalledTimes(2);
  });

  it("stays where it is when its dataset runs again", async () => {
    const Renderer = mapRenderers()["pin-map"] as ComponentType<WidgetRendererProps>;
    const show = (widget: Widget) =>
      render(<Renderer id="w" widget={widget} frame={fromRows(rows)} theme={light} />);
    show(pin);
    await screen.findByText("chart");
    press("Zoom in");
    cleanup();
    show(pin);
    await screen.findByText("chart");
    expect(geo().zoom).toBe(2);
    cleanup();
    show({ ...pin });
    await screen.findByText("chart");
    expect(geo()).toEqual({ zoom: 1, center: null });
    cleanup();

    // The host may give the same widget another map.
    const Other = mapRenderers({ world: async () => provinces })[
      "pin-map"
    ] as ComponentType<WidgetRendererProps>;
    render(<Other id="w" widget={pin} frame={fromRows(rows)} theme={light} />);
    await screen.findByText("chart");
    expect(geo()).toEqual({ zoom: 1, center: null });
  });

  it("describes the map in text, largest first", async () => {
    view({ ...pin, encoding: { ...pin.encoding, size: { field: "sales" } } }, rows);
    await screen.findByText("chart");
    expect(chart.label).toBe("Map, 3 places with data");
    expect(places()).toEqual([
      `Paris, Depot: ${num(1000)}`,
      "Madrid, Shop: 25",
      `Rome, Shop: ${formatNumber(null)}`,
    ]);
    cleanup();
    view({ ...pin, encoding: at }, rows.slice(0, 1));
    await screen.findByText("chart");
    expect(chart.label).toBe("Map, 1 place with data");
    expect(places()).toEqual(["40, -4"]);
    cleanup();
    view({ type: "region-map", encoding: { location: { field: "c" }, value: { field: "v" } } }, [
      { c: "ES", v: 0 },
      { c: "FR", v: 5 },
      { c: "DE", v: null },
    ]);
    await screen.findByText("chart");
    expect(places()).toEqual(["France: 5", "Spain: 0"]);
  });

  it("shortens a long text alternative", async () => {
    view(
      pin,
      Array.from({ length: 70 }, (_, i) => ({ ...rows[0], shop: `s${i}` })),
    );
    await screen.findByText("chart");
    expect(places()).toHaveLength(51);
    expect(places().at(-1)).toBe("20 more");
  });
});
