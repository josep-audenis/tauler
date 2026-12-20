// @vitest-environment jsdom
import type { Widget } from "@tauler/core";
import { fromRows } from "@tauler/data";
import { cleanup, render, waitFor } from "@testing-library/react";
import type { ECharts } from "echarts/core";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type ChartClick, EChart } from "./EChart.js";
import { createChart } from "./echartsRuntime.js";
import {
  builtinRenderers,
  cartesianOption,
  comboOption,
  funnelOption,
  heatmapOption,
  loadMap,
  type MapData,
  mapRenderers,
  pieOption,
  pinMapOption,
  radarOption,
  regionMapOption,
  resolveTheme,
  sankeyOption,
  scatterOption,
  sunburstOption,
  treemapOption,
} from "./index.js";
import { originalText, safeText } from "./safeText.js";

const PROTO = "__proto__";
const light = resolveTheme({ mode: "light" }, false);

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // jsdom has no layout: give charts a size.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
});

let before: string[];
beforeEach(() => {
  before = Object.getOwnPropertyNames(Object.prototype);
});
afterEach(() => {
  cleanup();
  const added = Object.getOwnPropertyNames(Object.prototype).filter((k) => !before.includes(k));
  // Clean up before failing, or the test runner breaks too.
  for (const key of added) Reflect.deleteProperty(Object.prototype, key);
  expect(added).toEqual([]);
});

/** The text of the drawing, without the invisible characters. */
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
  return svg.replaceAll("\u2060", "");
}
const count = (svg: string, text = PROTO) => svg.split(text).length - 1;

const square = (x: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [x, 0],
      [x + 10, 0],
      [x + 10, 10],
      [x, 10],
      [x, 0],
    ],
  ],
});
const places: MapData = {
  type: "FeatureCollection",
  features: [PROTO, "Girona"].map((name, i) => ({
    type: "Feature",
    properties: { name },
    geometry: square(i * 10),
  })),
};

const rows = fromRows([
  { a: PROTO, b: PROTO, c: "constructor", n: 3, lat: 5, lon: 5 },
  { a: "Other", b: "Else", c: PROTO, n: 2, lat: 5, lon: 15 },
]);
const a = { field: "a" };
const b = { field: "b" };
const n = { field: "n", title: PROTO };
const widget = (
  type: string,
  encoding: Widget["encoding"],
  options: Widget["options"] = {},
): Widget => ({ type, encoding, options });

describe("text that names a property of every object", () => {
  it.each(["bar", "line", "area"] as const)(
    "draws it as category, series, legend and axis title: %s",
    (kind) => {
      const chart = widget(
        `${kind}-chart`,
        { x: a, y: n, series: b },
        { xAxis: { title: PROTO }, yAxis: { title: PROTO } },
      );
      // Category, legend and two axis titles.
      expect(count(draw(cartesianOption(kind, chart, rows, light)))).toBe(4);
    },
  );

  it.each([
    ["combo", comboOption, { x: a, y: n, y2: b }],
    ["scatter", scatterOption, { x: n, y: n, series: b }],
    ["pie", pieOption, { category: a, value: n }],
    ["funnel", funnelOption, { category: a, value: n }],
    ["treemap", treemapOption, { category: a, detail: b, value: n }],
    ["sunburst", sunburstOption, { category: a, value: n }],
    ["sankey", sankeyOption, { from: a, to: { field: "c" }, value: n }],
    ["heatmap", heatmapOption, { rows: a, columns: b, values: n }],
    ["radar", radarOption, { series: a, value: n, value2: n, value3: n }],
  ] as const)("draws it in a %s chart", (type, build, encoding) => {
    expect(draw(build(widget(type, encoding), rows, light))).toContain(PROTO);
  });

  it("draws it on maps, and still finds the region", async () => {
    const map = await loadMap(async () => places);
    const region = regionMapOption(
      widget(
        "region-map",
        { location: a, value: n },
        { colorScale: { min: "#00ff00", max: "#ff0000" } },
      ),
      rows,
      light,
      map,
    );
    expect(draw(region)).toContain('fill="#808000"');
    const pins = pinMapOption(
      widget(
        "pin-map",
        { latitude: { field: "lat" }, longitude: { field: "lon" }, label: a, series: b },
        { labels: { show: true } },
      ),
      rows,
      light,
      map,
    );
    // Legend and label.
    expect(count(draw(pins))).toBe(2);
  });

  it("draws 'constructor' in two font sizes, each first in its cache", () => {
    const option = (fontSize: number) => ({
      xAxis: { type: "category", data: ["constructor", "Other"], axisLabel: { fontSize } },
      yAxis: { type: "value", axisLabel: { fontSize } },
      series: [{ type: "bar", data: [1, 2] }],
    });
    for (const size of [31, 32]) expect(count(draw(option(size)), "constructor")).toBe(1);
    expect(Object.keys(Object)).toEqual([]);
  });

  it("shows it in tooltips and reports the original text of a click", async () => {
    const chart = { current: null as ECharts | null };
    const onClick = vi.fn<(p: ChartClick) => void>();
    const option = cartesianOption(
      "bar",
      widget("bar-chart", { x: a, y: n, series: b }),
      rows,
      light,
    );
    const { container } = render(
      // Without the entrance, during which the bar has no height to click on.
      <EChart
        option={{ ...option, animation: false }}
        dark={false}
        onClick={onClick}
        instance={chart}
      />,
    );
    await waitFor(() => expect(container.querySelector("svg")).toBeTruthy(), { timeout: 10_000 });
    const shown = chart.current as ECharts;
    shown.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex: 0 });
    // Title and series.
    await waitFor(() =>
      expect(count((container.textContent ?? "").replaceAll("\u2060", ""))).toBeGreaterThanOrEqual(
        4,
      ),
    );
    const [zrX = 0, zrY = 0] = shown.convertToPixel({ seriesIndex: 0 }, [0, 1]);
    const { handler } = shown.getZr();
    for (const type of ["mousedown", "mouseup", "click"] as const)
      handler.dispatch(type, { zrX: zrX - 20, zrY } as never);
    expect(onClick).toHaveBeenCalledWith(
      expect.objectContaining({ name: PROTO, seriesName: PROTO }),
    );
  });

  it("sets the raw value when a region or a bar is clicked", async () => {
    const renderers = { ...builtinRenderers, ...mapRenderers({ places: async () => places }) };
    for (const [type, encoding, options] of [
      ["region-map", { location: a, value: n }, { map: "places" }],
      ["treemap", { category: a, value: n }, {}],
    ] as const) {
      const Renderer = renderers[type];
      if (!Renderer) throw new Error(type);
      const setVariable = vi.fn();
      const channel = type === "treemap" ? "category" : "location";
      const { container } = render(
        <Renderer
          id="w"
          widget={
            {
              ...widget(type, encoding, options),
              interactions: { click: { action: "setVariable", variable: "v", channel } },
            } as Widget
          }
          frame={rows}
          theme={light}
          variables={{ v: null }}
          setVariable={setVariable}
        />,
      );
      await waitFor(() => expect(container.querySelector("svg path")).toBeTruthy(), {
        timeout: 10_000,
      });
      const svg = container.querySelector("svg")?.parentElement as HTMLElement;
      for (const name of ["mousedown", "mouseup", "click"])
        svg.dispatchEvent(
          Object.assign(new MouseEvent(name, { bubbles: true }), { zrX: 200, zrY: 200 }),
        );
      await waitFor(() => expect(setVariable).toHaveBeenCalledWith("v", PROTO));
      cleanup();
    }
  });
});

describe("safeText", () => {
  it("breaks up every such name, anywhere in a text, and gives the original back", () => {
    const names = Object.getOwnPropertyNames(Object.prototype);
    for (const text of [...names, "a\n__proto__", "__proto__proto__", "constructors"]) {
      const safe = safeText(text);
      for (const name of names) expect(safe).not.toContain(name);
      expect(originalText(safe)).toBe(text);
    }
    expect(safeText("Sales\u2060")).toBe("Sales\u2060");
    expect(originalText("Sales\u2060")).toBe("Sales\u2060");
  });

  it("reaches nested text and what functions return, and leaves other objects alone", () => {
    const date = new Date();
    const nested = JSON.parse('{"a":[{"__proto__":"__proto__"}]}');
    const safe = safeText({ nested, date, label: (s: string) => `${s}: ${PROTO}`, n: 1, no: null });
    expect(JSON.stringify(safe.nested)).toBe('{"a":[{"__proto__":"__proto_\u2060_"}]}');
    expect(safe.date).toBe(date);
    expect(safe.label("x")).toBe("x: __proto_\u2060_");
    expect(safe).toMatchObject({ n: 1, no: null });
    expect(JSON.stringify(nested)).toBe('{"a":[{"__proto__":"__proto__"}]}');
  });
});
