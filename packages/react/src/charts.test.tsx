// @vitest-environment jsdom
import { builtinWidgets, createDashboard, validateWidgetConfig, type Widget } from "@tauler/core";
import { createDataEngine, fromRows, memoryAdapter } from "@tauler/data";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ChartClick } from "./EChart.js";
import { createChart } from "./echartsRuntime.js";
import { DashboardViewer, DIMMED, formatNumber, funnelOption, resolveTheme } from "./index.js";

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
