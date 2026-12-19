// @vitest-environment jsdom
import { builtinWidgets, createDashboard, validateWidgetConfig, type Widget } from "@tauler/core";
import { createDataEngine, fromRows, memoryAdapter } from "@tauler/data";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createChart } from "./echartsRuntime.js";
import { DashboardViewer, DIMMED, funnelOption, resolveTheme } from "./index.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const light = resolveTheme({ mode: "light", labels: { empty: "(None)", true: "Yes" } }, false);

/** The SVG ECharts draws for an option: proves the chart type is registered and labels appear. */
function draw(option: Record<string, unknown>): string {
  const chart = createChart(null, undefined, {
    renderer: "svg",
    ssr: true,
    width: 600,
    height: 400,
  });
  chart.setOption(option);
  const svg = chart.renderToSVGString();
  chart.dispose();
  return svg;
}

/** Render one widget over `rows` in the viewer, `empty` to filter every row out. */
function view(widget: Widget, rows: Record<string, unknown>[], empty = false) {
  const transforms = empty ? [{ type: "limit", count: 0 }] : [];
  const dash = createDashboard();
  const res = dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "dataset.add", payload: { id: "d", source: "mem", query: { table: "t" }, transforms } },
    { type: "widget.add", payload: { id: "w", ...widget, dataset: "d" } },
  ]);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  const provider = createDataEngine({
    adapters: [memoryAdapter],
    connections: () => ({ tables: { t: rows } }),
  });
  render(<DashboardViewer document={dash.document} provider={provider} />);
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
      "Lead: 100",
      expect.stringMatching(/^Won: 30 \(30[.,]0\s?%\)$/),
      expect.stringMatching(/^Paid: 15 \(50[.,]0\s?%\)$/),
    ]);
    expect(option.tooltip.valueFormatter(15, 2)).toMatch(
      /^15 · 50[.,]0\s?% of previous · 15[.,]0\s?% of first$/,
    );
    expect(draw(option)).toContain("Lead: 100");
  });

  it("offers one kind of label at a time", () => {
    const content = (c: string) => labels(build(deals, { labels: { content: c } }));
    expect(content("category")).toEqual(["Lead", "Won", "Paid"]);
    expect(content("value")).toEqual(["100", "30", "15"]);
    expect(content("percent")).toEqual([
      "",
      expect.stringMatching(/^30[.,]0\s?%$/),
      expect.stringMatching(/^50[.,]0\s?%$/),
    ]);
  });

  it("shows empty categories and stages without a number, with no made-up percentages", () => {
    const option = build([
      { stage: null, deals: 0 },
      { stage: true, deals: 10 },
      { stage: "Won", deals: null },
      { stage: "Paid", deals: 5 },
    ]);
    expect(labels(option)).toEqual(["(None): 0", "Yes: 10", "Won: —", "Paid: 5"]);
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

  it("says so when there is no data or a field is missing", async () => {
    view(funnel, deals, true);
    expect(await screen.findByText("No data")).toBeTruthy();
    cleanup();
    view({ ...funnel, encoding: { ...funnel.encoding, value: { field: "nope" } } }, deals);
    await waitFor(() => expect(document.body.textContent).toContain('"nope"'));
  });
});
