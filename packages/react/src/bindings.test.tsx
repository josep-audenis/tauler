// @vitest-environment jsdom
import {
  barChartWidget,
  builtinWidgets,
  createDashboard,
  type JsonValue,
  lineChartWidget,
  type Widget,
} from "@tauler/core";
import { createDataEngine, fromRows, memoryAdapter, toRows } from "@tauler/data";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DashboardViewer,
  groupRows,
  MatrixRenderer,
  resolveTheme,
  TableRenderer,
  TimelineRenderer,
  type WidgetRenderer,
  withFieldFormats,
} from "./index.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const theme = resolveTheme({ mode: "light" }, false);
const frame = fromRows([
  { signed: "2026-05-20", contract: "a", region: "North", value: 10 },
  { signed: "2026-04-02", contract: "b", region: "North", value: 20 },
  { signed: "2026-04-28", contract: "b", region: "South", value: 5 },
  { signed: null, contract: "c", region: "South", value: 1 },
]);

describe("groupRows", () => {
  const bars = (encoding: Widget["encoding"]): Widget => ({
    type: "bar-chart",
    ...(encoding ? { encoding } : {}),
  });

  it("leaves widgets without such settings alone", () => {
    const widget = bars({ x: { field: "region" }, y: { field: "value" } });
    const result = groupRows(widget, frame, barChartWidget);
    expect(result.widget).toBe(widget);
    expect(result.frame).toBe(frame);
  });

  it("groups dates into named periods in order, and names the columns", () => {
    const widget = bars({
      x: { field: "signed", timeUnit: "month" },
      y: { field: "contract", aggregate: "countDistinct" },
    });
    const result = groupRows(widget, frame, barChartWidget);
    expect(result.widget.encoding).toMatchObject({
      x: { field: "signed (month)", title: "signed (month)" },
      y: { field: "Distinct contract", title: "Distinct contract" },
    });
    expect(toRows(result.frame).filter((r) => r["signed (month)"] !== null)).toEqual([
      { "signed (month)": "2026-04", "Distinct contract": 1 },
      { "signed (month)": "2026-05", "Distinct contract": 1 },
    ]);
  });

  it("keeps dates on a time axis, splits by series and keeps typed titles", () => {
    const widget: Widget = {
      type: "line-chart",
      encoding: {
        x: { field: "signed", timeUnit: "quarter", title: "Quarter" },
        y: { field: "value" },
        series: { field: "region" },
      },
    };
    const result = groupRows(widget, frame, lineChartWidget);
    expect(result.widget.encoding?.x?.title).toBe("Quarter");
    const x = result.widget.encoding?.x?.field ?? "";
    expect(result.frame.fields.find((f) => f.name === x)?.type).toBe("date");
    expect(toRows(result.frame).filter((r) => r[x] !== null)).toEqual([
      { [x]: "2026-04-01", region: "North", [result.widget.encoding?.y?.field ?? ""]: 30 },
      { [x]: "2026-04-01", region: "South", [result.widget.encoding?.y?.field ?? ""]: 5 },
    ]);
  });
});

describe("withFieldFormats", () => {
  const filled = (widget: Widget, fieldInfo: Parameters<typeof withFieldFormats>[1]) =>
    withFieldFormats(widget, fieldInfo, builtinWidgets.get(widget.type));
  const euro = { style: "currency", currency: "EUR" } as const;
  const info = { value: { format: euro } };

  it("fills in the formats a widget does not set itself", () => {
    const kpi: Widget = { type: "kpi", encoding: { value: { field: "value" } } };
    expect(filled(kpi, info).options).toEqual({ value: { format: euro } });
    const own = { ...kpi, options: { value: { format: { style: "percent" } } } } as Widget;
    expect(filled(own, info).options).toEqual(own.options);
    expect(
      filled({ type: "table", options: { columnFormats: { n: { decimals: 1 } } } }, info).options,
    ).toEqual({ columnFormats: { value: euro, n: { decimals: 1 } } });
    const bars: Widget = {
      type: "bar-chart",
      encoding: { x: { field: "region" }, y: { field: "value" } },
      options: { yAxis: { label: "Sales" } },
    };
    expect(filled(bars, info).options).toMatchObject({
      yAxis: { label: "Sales", format: euro },
      dataLabels: { format: euro },
    });
    expect(filled(bars, undefined)).toBe(bars);
  });

  it("does not format a count as the counted field", () => {
    const count = { field: "value", aggregate: "count" } as const;
    expect(filled({ type: "kpi", encoding: { value: count } }, info).options).toEqual({});
    expect(
      filled(
        {
          type: "kpi",
          encoding: { value: { field: "value" } },
          options: { aggregate: "countDistinct" },
        },
        info,
      ).options,
    ).toEqual({ aggregate: "countDistinct" });
  });

  it("only fills in options every widget type has", () => {
    for (const [type, def] of builtinWidgets) {
      const encoding = Object.fromEntries(
        Object.keys(def.channels).map((channel) => [channel, { field: "value" }]),
      );
      const { options } = filled({ type, encoding }, info);
      const required =
        type === "slicer" ? { variable: "v" } : type === "text" ? { content: "" } : {};
      const parsed = def.options.safeParse({ ...required, ...options });
      expect(parsed.error?.issues ?? [], type).toEqual([]);
    }
  });
});

const matrix: Widget = {
  type: "matrix",
  encoding: { rows: { field: "signed", timeUnit: "month" }, values: { field: "value" } },
  interactions: { click: { variable: "from", endVariable: "to", channel: "rows" } },
};
const grouped = groupRows(matrix, frame, builtinWidgets.get("matrix"));
const Matrix: WidgetRenderer = (props) => <MatrixRenderer {...props} {...grouped} />;

describe("clicking a period", () => {
  function show(
    Renderer: WidgetRenderer,
    widget: Widget,
    variables: Record<string, JsonValue> = {},
  ) {
    const setVariable = vi.fn();
    render(
      <Renderer
        id="w"
        widget={widget}
        frame={frame}
        theme={theme}
        variables={variables}
        setVariable={setVariable}
      />,
    );
    return setVariable;
  }

  it("sets the first and last day, and clears both on a second click", () => {
    const set = show(Matrix, matrix);
    fireEvent.click(screen.getByText("2026-04"));
    expect(set.mock.calls).toEqual([
      ["from", "2026-04-01"],
      ["to", "2026-04-30"],
    ]);
    cleanup();
    const again = show(Matrix, matrix, { from: "2026-04-01", to: "2026-04-30" });
    const row = (name: string) => screen.getByText(name).closest("tr");
    expect(row("2026-04")?.getAttribute("aria-selected")).toBe("true");
    expect(row("2026-05")?.getAttribute("aria-selected")).toBe("false");
    fireEvent.click(screen.getByText("2026-04"));
    expect(again.mock.calls).toEqual([
      ["from", null],
      ["to", null],
    ]);
  });

  it("sets both ends to the same value without a period", () => {
    const set = show(TableRenderer, {
      type: "table",
      interactions: {
        click: { variable: "from", endVariable: "to", channel: "signed" },
      },
    });
    fireEvent.click(screen.getByText("a"));
    expect(set.mock.calls).toEqual([
      ["from", "2026-05-20"],
      ["to", "2026-05-20"],
    ]);
    cleanup();
    const bars = show(TimelineRenderer, {
      type: "timeline",
      encoding: {
        label: { field: "contract" },
        start: { field: "signed" },
        end: { field: "signed" },
      },
      interactions: { click: { variable: "picked", channel: "label" } },
    });
    fireEvent.click(screen.getAllByText("a")[0] as HTMLElement);
    expect(bars).toHaveBeenCalledWith("picked", "a");
  });
});

describe("table pages", () => {
  it("shows one page at a time and returns to the first when sorting", () => {
    const rows = fromRows(Array.from({ length: 240 }, (_, n) => ({ n })));
    const { container } = render(
      <TableRenderer
        id="t"
        widget={{ type: "table", options: { pageSize: 25 } }}
        frame={rows}
        theme={theme}
      />,
    );
    const cells = () => [...container.querySelectorAll("tbody td")].map((c) => c.textContent);
    const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByText("1–25 of 240")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous" }).matches(":disabled")).toBe(true);
    for (let i = 0; i < 9; i++) press("Next");
    expect(screen.getByText("226–240 of 240")).toBeTruthy();
    expect(cells()).toHaveLength(15);
    expect(screen.getByRole("button", { name: "Next" }).matches(":disabled")).toBe(true);
    expect(container.querySelector("tbody tr")?.getAttribute("aria-rowindex")).toBe("227");
    fireEvent.click(within(container.querySelector("thead") as HTMLElement).getByRole("button"));
    expect(cells()[0]).toBe("0");
    expect(screen.queryByText(/more rows/)).toBeNull();
  });
});

describe("a slicer on the dataset its variable filters", () => {
  it("keeps offering every value while the other widgets are filtered", async () => {
    const dash = createDashboard({ title: "Sales" });
    const res = dash.transaction([
      { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
      { type: "variable.add", payload: { id: "region", type: "string", multiple: true } },
      {
        type: "dataset.add",
        payload: {
          id: "sales",
          source: "mem",
          query: { table: "sales" },
          transforms: [
            { type: "filter", field: "region", operator: "in", value: { $var: "region" } },
          ],
        },
      },
      {
        type: "widget.add",
        payload: {
          id: "pick",
          type: "slicer",
          dataset: "sales",
          encoding: { field: { field: "region" } },
          options: { variable: "region", style: "list" },
        },
      },
      { type: "widget.add", payload: { id: "rows", type: "table", dataset: "sales" } },
    ]);
    if (!res.ok) throw new Error(JSON.stringify(res.errors));
    const provider = createDataEngine({
      adapters: [memoryAdapter],
      connections: () => ({
        tables: { sales: [{ region: "North" }, { region: "South" }, { region: null }] },
      }),
    });
    const { container } = render(<DashboardViewer document={dash.document} provider={provider} />);
    const rows = () => container.querySelectorAll("tbody tr").length;
    await waitFor(() => expect(rows()).toBe(3));
    fireEvent.click(screen.getByRole("button", { name: "South" }));
    await waitFor(() => expect(rows()).toBe(1));
    expect(screen.getByRole("button", { name: "North" })).toBeTruthy();
    // The rows without a region can be picked too.
    fireEvent.click(screen.getByRole("button", { name: "(Blank)" }));
    await waitFor(() => expect(rows()).toBe(2));
  });
});
