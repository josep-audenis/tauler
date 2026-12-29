// @vitest-environment jsdom
import { builtinWidgets, type Widget } from "@tauler/core";
import { fromRows, type Row, visualValues } from "@tauler/data";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  boxPlotOption,
  candlestickOption,
  cartesianOption,
  comboOption,
  funnelOption,
  gaugeOption,
  groupRows,
  heatmapOption,
  histogramOption,
  KpiRenderer,
  MatrixRenderer,
  pieOption,
  radarOption,
  resolveTheme,
  sankeyOption,
  scatterOption,
  sunburstOption,
  treemapOption,
  waterfallOption,
} from "./index.js";

/**
 * `visualValues` tells an agent what people see, so it is held to what the renderers draw: both get
 * the same rows, with repeated categories, empty values, amounts below zero and dates out of order.
 */
const theme = resolveTheme({ mode: "light", labels: { empty: "none" } }, false);
const frame = fromRows(
  Array.from({ length: 40 }, (_, i) => ({
    day: `2026-0${1 + ((i * 5) % 4)}-1${i % 3}`,
    region: ["North", "South", null, "West"][i % 4] ?? null,
    place: ["South", "West", "North"][i % 3] ?? null,
    n: i % 11 === 0 ? null : ((i * 37) % 50) - 9,
    m: (i * 13) % 17,
  })),
);
const enc = (fields: Record<string, string | object>) =>
  Object.fromEntries(
    Object.entries(fields).map(([c, f]) => [c, typeof f === "string" ? { field: f } : f]),
  ) as NonNullable<Widget["encoding"]>;
const widgetOf = (
  type: string,
  fields: Record<string, string | object>,
  options: NonNullable<Widget["options"]> = {},
): Widget => ({ type, dataset: "d", encoding: enc(fields), options });
const valuesOf = (widget: Widget) => visualValues(widget, frame, builtinWidgets.get(widget.type));

type Build = (widget: Widget, data: typeof frame, look: typeof theme) => Record<string, unknown>;
/** Series of the chart as it is drawn, after the bindings are applied. */
function drawn(widget: Widget, build: Build) {
  const bound = groupRows(widget, frame, builtinWidgets.get(widget.type));
  return build(bound.widget, bound.frame, theme) as ReturnType<typeof JSON.parse>;
}
const text = (v: unknown) => (v === null ? "none" : String(v));
/** Sorted, rounded far below what anyone sees, and without what is not drawn. */
const same = (rows: unknown[][]) =>
  rows
    .filter((r) => r.at(-1) !== null && r.at(-1) !== undefined)
    .map((r) => r.map((v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v)).join(" | "))
    .sort();
const columns = (rows: Row[]) => rows.map((r) => Object.values(r));
/** Rows with the texts of these channels' categories, then the value. */
const labelled = (widget: Widget, ...channels: string[]) => {
  const { encoding } = groupRows(widget, frame, builtinWidgets.get(widget.type)).widget;
  return valuesOf(widget).rows.map((r) => [
    ...channels.map((c) => text(r[encoding?.[c]?.field ?? ""] ?? null)),
    Object.values(r).at(-1),
  ]);
};

describe("visualValues gives what the visual draws", () => {
  const bars = (kind: "line" | "bar" | "area") => (w: Widget, f: typeof frame, t: typeof theme) =>
    cartesianOption(kind, w, f, t);

  it.each([
    ["bar-chart", {}],
    ["bar-chart", { y: { field: "n", aggregate: "avg" } }],
    ["bar-chart", { x: { field: "day", timeUnit: "month" } }],
    ["line-chart", { x: "region", series: "place" }],
  ])("%s over categories %j", (type, fields) => {
    const widget = widgetOf(type, { x: "region", y: "n", series: "place", ...fields });
    const option = drawn(widget, bars(type === "bar-chart" ? "bar" : "line"));
    const cells = option.series.flatMap((s: { name: string; data: unknown[] }) =>
      s.data.map((v, i) => [option.xAxis.data[i], s.name, v]),
    );
    expect(cells.length).toBeGreaterThan(5);
    expect(same(labelled(widget, "x", "series"))).toEqual(same(cells));
  });

  it.each([
    ["area-chart", "day", undefined],
    ["line-chart", { field: "day", timeUnit: "month" }, "max"],
    ["bar-chart", { field: "day", type: "temporal" }, undefined],
  ])("%s along time, %j", (type, x, aggregate) => {
    const y = { field: "n", ...(aggregate ? { aggregate } : {}) };
    const widget = widgetOf(type, { x, y });
    const points = drawn(widget, bars(type === "bar-chart" ? "bar" : "area")).series[0].data;
    const rows = columns(valuesOf(widget).rows);
    expect(rows.length).toBeGreaterThan(3);
    expect(rows).toEqual(points);
  });

  it("combo chart, with both measures", () => {
    const widget = widgetOf("combo-chart", { x: "region", y: "n", y2: "m" });
    const { xAxis, series } = drawn(widget, comboOption);
    const cells = xAxis.data.map((c: string, i: number) => [
      c,
      ...series.map((s: { data: (number | { value: number })[] }) => s.data[i]),
    ]);
    expect(same(columns(valuesOf(widget).rows).map(([c, ...v]) => [text(c), ...v]))).toEqual(
      same(cells),
    );
  });

  it.each([
    ["pie-chart", pieOption as Build],
    ["funnel-chart", funnelOption as Build],
  ])("%s", (type, build) => {
    const widget = widgetOf(type, { category: "region", value: "n" });
    const data = drawn(widget, build).series[0].data as { name: string; value: number }[];
    expect(data).toHaveLength(4);
    expect(same(labelled(widget, "category"))).toEqual(same(data.map((d) => [d.name, d.value])));
  });

  it("waterfall, with its total", () => {
    const widget = widgetOf("waterfall-chart", { category: "region", value: "n" });
    const { totals } = valuesOf(widget);
    const sum = frame.columns.n?.reduce<number>((s, v) => s + (typeof v === "number" ? v : 0), 0);
    expect(totals).toEqual([{ n: sum }]);
    const option = JSON.stringify(drawn(widget, waterfallOption));
    for (const [name, change] of labelled(widget, "category")) {
      expect(option).toContain(String(name));
      expect(option).toContain(String(change));
    }
    expect(option).toContain(String(sum));
    const without = { ...widget, options: { total: { show: false } } };
    expect(valuesOf(without).totals).toBeUndefined();
  });

  it.each([
    ["treemap", treemapOption as Build],
    ["sunburst", sunburstOption as Build],
  ])("%s, without what is not above zero", (type, build) => {
    const widget = widgetOf(type, { category: "region", detail: "place", value: "n" });
    const { rows } = valuesOf(widget);
    expect(rows.length).toBeGreaterThan(5);
    const option = JSON.stringify(drawn(widget, build));
    for (const { n } of rows) expect(option).toContain(`${n}`);
    const all = visualValues({ ...widget, type: "pie-chart" }, frame, builtinWidgets.get(type));
    expect(all.rows.length).toBeGreaterThanOrEqual(rows.length);
    expect(rows.every((r) => Number(r.n) > 0)).toBe(true);
  });

  it("sankey, without places that flow into themselves", () => {
    const widget = widgetOf("sankey", { from: "region", to: "place", value: "m" });
    const { links } = drawn(widget, sankeyOption as Build).series[0];
    const flows = links.map((l: { source: string; target: string; value: number }) => [
      l.source,
      l.target,
      l.value,
    ]);
    expect(same(labelled(widget, "from", "to"))).toEqual(same(flows));
  });

  it.each(["sum", "avg", "countDistinct"])("heatmap with %s", (aggregate) => {
    const widget = widgetOf(
      "heatmap",
      { rows: "region", columns: "place", values: "n" },
      { aggregate },
    );
    const cells = drawn(widget, heatmapOption).series[0].data.map(
      (c: { channels: Record<string, string>; value: number[] }) => [
        c.channels.rows,
        c.channels.columns,
        c.value[2],
      ],
    );
    expect(same(labelled(widget, "rows", "columns"))).toEqual(same(cells));
  });

  it("radar chart", () => {
    const widget = widgetOf(
      "radar-chart",
      { series: "region", value: "n", value2: "m" },
      { aggregate: "avg" },
    );
    const shapes = drawn(widget, radarOption).series[0].data as { name: string; value: number[] }[];
    expect(same(columns(valuesOf(widget).rows).map(([s, ...v]) => [text(s), ...v]))).toEqual(
      same(shapes.map((s) => [s.name, ...s.value])),
    );
  });

  it("gauge, histogram, box plot, scatter and candlestick", () => {
    const gauge = widgetOf("gauge", { value: "n" }, { aggregate: "max", target: 45 });
    const { value } = drawn(gauge, gaugeOption).series[0].data[0];
    expect(valuesOf(gauge).rows).toEqual([{ value, target: 45 }]);

    const histogram = widgetOf("histogram", { value: "n" }, { bins: 5 });
    const ranges = valuesOf(histogram).rows;
    expect(ranges.reduce((s, r) => s + Number(r.value), 0)).toBe(
      frame.columns.n?.filter((v) => v !== null).length,
    );
    const bins = JSON.stringify(drawn(histogram, histogramOption as Build).series);
    for (const r of ranges) expect(bins).toContain(`${r.value}`);

    const box = widgetOf("box-plot", { category: "region", value: "n" });
    const spread = valuesOf(box).rows;
    expect(spread.map((r) => text(r.region))).toEqual(drawn(box, boxPlotOption).xAxis.data);
    const boxes = JSON.stringify(drawn(box, boxPlotOption));
    for (const { q1, median, q3 } of spread)
      for (const v of [q1, median, q3]) expect(boxes).toContain(`${v}`);

    const scatter = widgetOf("scatter-chart", { x: "n", y: "m" });
    expect(columns(valuesOf(scatter).rows)).toEqual(
      drawn(scatter, scatterOption).series[0].data.map((p: unknown[]) => p.slice(0, 2)),
    );

    const prices = { date: "day", open: "m", high: "m", low: "m", close: "m" };
    const candles = widgetOf("candlestick-chart", prices);
    const days = valuesOf(candles).rows.map((r) => r.day);
    expect(days).toEqual([...days].sort());
    expect(JSON.stringify(drawn(candles, candlestickOption as Build))).toContain(String(days[0]));
  });
});

describe("visualValues gives what the element shows", () => {
  afterEach(cleanup);
  const props = (widget: Widget) => ({ id: "w", widget, frame, theme });

  it("matrix, with the totals of rows, columns and everything", () => {
    const fields = { rows: "region", columns: "place", values: "n" };
    const widget = widgetOf("matrix", fields, { aggregate: "avg", format: { decimals: 6 } });
    render(<MatrixRenderer {...props(widget)} />);
    const shown = screen.getAllByRole("cell").map((c) => c.textContent);
    const { rows, totals = [] } = valuesOf(widget);
    const numbers = [...rows, ...totals].map((r) =>
      new Intl.NumberFormat(undefined, {
        minimumFractionDigits: 6,
        maximumFractionDigits: 6,
      }).format(Number(r["Average n"])),
    );
    expect(rows).toHaveLength(12);
    expect(totals).toHaveLength(4 + 3 + 1);
    expect([...numbers].sort()).toEqual([...shown].sort());
    const plain = widgetOf("matrix", { rows: "region", values: "n" });
    expect(valuesOf(plain).totals).toHaveLength(1);
    expect(valuesOf({ ...plain, options: { totals: false } }).totals).toBeUndefined();
  });

  it("KPI, with the period before and its target", () => {
    const widget = widgetOf("kpi", { value: "n" }, { comparison: { target: 100 } });
    render(<KpiRenderer {...props(widget)} />);
    const [row] = valuesOf(widget).rows;
    expect(row).toEqual({ value: expect.any(Number), target: 100 });
    expect(screen.getByText(new Intl.NumberFormat().format(Number(row?.value)))).toBeTruthy();

    const now = new Date();
    const month = (back: number) => {
      const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
    };
    const recent = fromRows([
      { day: month(0), n: 5 },
      { day: month(1), n: 4 },
      { day: month(3), n: 100 },
    ]);
    const compared = widgetOf(
      "kpi",
      { value: "n", date: "day" },
      { comparison: { period: "month" } },
    );
    expect(visualValues(compared, recent, builtinWidgets.get("kpi")).rows).toEqual([
      { value: 5, previous: 4 },
    ]);
  });

  it("table: the columns it shows, or all of them", () => {
    const table = widgetOf("table", {}, { columns: ["m", "region"] });
    expect(valuesOf(table).rows[0]).toEqual({ m: 0, region: "North" });
    expect(Object.keys(valuesOf(widgetOf("table", {})).rows[0] ?? {})).toHaveLength(5);
  });
});
