import { type Command, createDashboard, type Dashboard, openDashboard } from "@tauler/core";
import { samples } from "./samples.js";

/** Built-in data keeps the public demo useful without touching a visitor's browser storage. */
const DEMO_CONNECTION = "demo:revenue";
const SAMPLES_CONNECTION = "demo:samples";

/** Connection config of the built-in data, or undefined for any other ref. */
export function demoConnection(ref: string | undefined) {
  if (ref === DEMO_CONNECTION) return { text: DEMO_CSV };
  if (ref === SAMPLES_CONNECTION) return { data: samples };
  return undefined;
}

const DEMO_CSV = `month,region,revenue,orders,newCustomers
2026-01-01,North,57233,287,105
2026-01-01,South,38189,177,78
2026-01-01,West,31681,147,71
2026-02-01,North,55530,308,121
2026-02-01,South,42200,195,67
2026-02-01,West,35775,191,124
2026-03-01,North,57440,277,84
2026-03-01,South,39530,210,102
2026-03-01,West,30728,146,110
2026-04-01,North,60223,301,72
2026-04-01,South,39303,181,78
2026-04-01,West,35667,165,72
2026-05-01,North,63306,295,132
2026-05-01,South,47343,225,97
2026-05-01,West,33237,159,125
2026-06-01,North,58633,310,98
2026-06-01,South,47594,235,95
2026-06-01,West,36491,174,94
2026-07-01,North,63643,323,88
2026-07-01,South,43257,197,136
2026-07-01,West,37210,173,131
2026-08-01,North,58227,283,86
2026-08-01,South,45702,226,124
2026-08-01,West,40163,202,89`;

const euros = { style: "currency", currency: "EUR", compact: true, decimals: 0 } as const;
const seriesColors = { North: "#bf452a", South: "#234641", West: "#da9748" };

/** Adds a widget to a page; `encoding` has the field of each channel. */
const visual = (
  page: string,
  [x, y, w, h]: [number, number, number, number],
  type: string,
  title: string | undefined,
  dataset?: string,
  encoding: Record<string, string> = {},
  options: Record<string, unknown> = {},
  more: Record<string, unknown> = {},
) =>
  ({
    type: "widget.add",
    payload: {
      id: `${page}-${type}`,
      type,
      ...(title ? { title } : {}),
      ...(dataset ? { dataset } : {}),
      encoding: Object.fromEntries(
        Object.entries(encoding).map(([channel, field]) => [channel, { field }]),
      ),
      options,
      page,
      position: { x, y, w, h },
      ...more,
    },
  }) as Command;

/** The pages after the overview. With it, they show every built-in visual. */
const morePages: Command[] = [
  { type: "page.add", payload: { id: "overview", title: "Overview" } },
  { type: "page.add", payload: { id: "sales", title: "Sales" } },
  { type: "page.add", payload: { id: "orders", title: "Orders" } },
  { type: "page.add", payload: { id: "business", title: "Business" } },
  {
    type: "source.add",
    payload: {
      id: "samples",
      adapter: "json",
      connectionRef: SAMPLES_CONNECTION,
      title: "Coffee company",
    },
  },
  ...Object.keys(samples)
    // The overview has sales of its own.
    .filter((name) => name !== "sales")
    .map(
      (name): Command => ({
        type: "dataset.add",
        payload: {
          id: name,
          source: "samples",
          query: { path: name },
          ...(name === "orders" && {
            transforms: [
              { type: "filter", field: "region", operator: "in", value: { $var: "region" } },
            ],
          }),
        },
      }),
    ),
  {
    type: "dataset.add",
    payload: {
      id: "monthly",
      source: "sales",
      transforms: [
        {
          type: "aggregate",
          groupBy: ["month"],
          measures: ["revenue", "orders", "newCustomers"].map((field) => ({
            field,
            operation: "sum",
            as: field,
          })),
        },
      ],
    },
  },

  visual("sales", [0, 0, 12, 2], "text", undefined, undefined, undefined, {
    markdown: true,
    content:
      "## Eight months of sales\n\nRevenue grew in **every region**. Months with more orders brought in more revenue. Click a slice to filter by region, or expand a visual to see it larger.",
  }),
  visual(
    "sales",
    [0, 2, 6, 4],
    "pie-chart",
    "Share of revenue",
    "byRegion",
    { category: "region", value: "revenue" },
    { slices: { donut: true }, seriesColors },
    { interactions: { click: { variable: "region", channel: "category" } } },
  ),
  visual(
    "sales",
    [6, 2, 6, 4],
    "gauge",
    "Orders against the goal",
    "monthly",
    { value: "orders" },
    { max: 8000, target: 6000 },
  ),
  visual(
    "sales",
    [0, 6, 6, 5],
    "combo-chart",
    "Revenue and orders",
    "monthly",
    { x: "month", y: "revenue", y2: "orders" },
    { yAxis: { format: euros }, legend: { position: "top" } },
  ),
  visual(
    "sales",
    [6, 6, 6, 5],
    "line-chart",
    "New customers",
    "allSales",
    { x: "month", y: "newCustomers", series: "region" },
    { legend: { position: "top" }, seriesColors },
  ),
  visual(
    "sales",
    [0, 11, 4, 5],
    "scatter-chart",
    "Orders and revenue",
    "allSales",
    { x: "orders", y: "revenue", series: "region" },
    { yAxis: { format: euros }, legend: { position: "top" }, seriesColors },
  ),
  visual(
    "sales",
    [4, 11, 4, 5],
    "matrix",
    "Revenue by month",
    "allSales",
    { rows: "month", columns: "region", values: "revenue" },
    { format: euros, totals: false, colorScale: { min: "#fffefa", max: "#f49a73" } },
  ),
  visual(
    "sales",
    [8, 11, 4, 5],
    "table",
    "Monthly totals",
    "monthly",
    {},
    { columns: ["month", "orders", "revenue"], columnFormats: { revenue: euros } },
  ),

  visual(
    "orders",
    [0, 0, 4, 3],
    "slicer",
    "Filter by region",
    "allSales",
    { field: "region" },
    { variable: "region", style: "buttons", showAll: true },
  ),
  visual(
    "orders",
    [4, 0, 8, 6],
    "region-map",
    "Sales by country",
    "orders",
    { location: "country", value: "amount" },
    { format: euros },
  ),
  visual(
    "orders",
    [0, 3, 4, 3],
    "histogram",
    "Order value in euros",
    "orders",
    { value: "amount" },
    { bins: 12 },
  ),
  visual(
    "orders",
    [0, 6, 6, 5],
    "treemap",
    "Sales by product",
    "orders",
    { category: "category", detail: "product", value: "amount" },
    { format: euros },
  ),
  visual(
    "orders",
    [6, 6, 6, 5],
    "sankey",
    "From channel to region",
    "orders",
    { from: "channel", to: "region", value: "amount" },
    {
      format: euros,
      seriesColors: { ...seriesColors, Online: "#7564a0", Shops: "#457b9d", Partners: "#8a8f86" },
    },
  ),
  visual("orders", [0, 11, 6, 5], "box-plot", "Delivery time in days", "orders", {
    category: "region",
    value: "deliveryDays",
  }),
  visual(
    "orders",
    [6, 11, 6, 5],
    "sunburst",
    "Regions and countries",
    "orders",
    { category: "region", detail: "country", value: "amount" },
    { format: euros, seriesColors },
  ),

  visual("business", [0, 0, 5, 5], "funnel-chart", "From visit to order", "checkout", {
    category: "stage",
    value: "visitors",
  }),
  visual(
    "business",
    [5, 0, 7, 5],
    "heatmap",
    "Visits by hour",
    "visits",
    { rows: "weekday", columns: "hour", values: "visits" },
    { dataLabels: { show: true } },
  ),
  visual(
    "business",
    [0, 5, 7, 5],
    "waterfall-chart",
    "Profit in € thousands",
    "profit",
    { category: "step", value: "thousands" },
    {
      total: { label: "Profit" },
      yAxis: { format: { style: "number" } },
      dataLabels: { show: true, format: { style: "number" } },
    },
  ),
  visual(
    "business",
    [7, 5, 5, 5],
    "radar-chart",
    "Supplier scores",
    "suppliers",
    {
      series: "supplier",
      value: "quality",
      value2: "price",
      value3: "delivery",
      value4: "support",
      value5: "range",
    },
    { aggregate: "avg", max: 5 },
  ),
  visual("business", [0, 10, 6, 5], "candlestick-chart", "Coffee price", "prices", {
    date: "day",
    open: "open",
    high: "high",
    low: "low",
    close: "close",
  }),
  visual("business", [6, 10, 6, 5], "timeline", "Contracts", "contracts", {
    label: "contract",
    start: "start",
    end: "end",
    series: "kind",
  }),
  visual(
    "business",
    [0, 15, 12, 6],
    "pin-map",
    "Our shops",
    "shops",
    { latitude: "lat", longitude: "lon", label: "shop", size: "revenue", series: "kind" },
    { labels: { show: true }, format: euros },
  ),
];

export function createDemoDashboard(): Dashboard {
  const dashboard = createDashboard({
    id: "revenue-pulse",
    title: "Revenue pulse",
    description: "Interactive sample dashboard built with Tauler.",
  });
  const result = dashboard.transaction([
    { type: "layout.update", payload: { rowHeight: 68 } },
    {
      type: "theme.update",
      payload: {
        mode: "light",
        palette: ["#bf452a", "#234641", "#da9748", "#7564a0", "#457b9d"],
        fontFamily: "Inter, Arial, sans-serif",
        text: "#17211f",
        mutedText: "#545b57",
        background: "#f9f8f4",
        surface: "#fffefa",
        border: "#d7d8d1",
        radius: 10,
        gap: 16,
      },
    },
    {
      type: "source.add",
      payload: { id: "sales", adapter: "csv", connectionRef: DEMO_CONNECTION, title: "Demo sales" },
    },
    {
      type: "variable.add",
      payload: { id: "region", type: "string", multiple: true, title: "Region" },
    },
    // Keep every region available to the slicer, even while the KPIs are filtered.
    { type: "dataset.add", payload: { id: "allSales", source: "sales" } },
    {
      type: "dataset.add",
      payload: {
        id: "byRegion",
        source: "sales",
        transforms: [
          {
            type: "aggregate",
            groupBy: ["region"],
            measures: [{ field: "revenue", operation: "sum", as: "revenue" }],
          },
        ],
      },
    },
    {
      type: "dataset.add",
      payload: {
        id: "sales",
        source: "sales",
        transforms: [
          { type: "filter", field: "region", operator: "in", value: { $var: "region" } },
        ],
        fieldInfo: {
          revenue: { group: "Metrics", hint: "Revenue in EUR" },
          orders: { group: "Metrics", hint: "Completed orders" },
          newCustomers: { label: "New customers", group: "Metrics", hint: "First-time customers" },
          month: { group: "Dimensions", hint: "Month" },
          region: { group: "Dimensions", hint: "Sales region" },
        },
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "revenue",
        type: "kpi",
        title: "Revenue",
        dataset: "sales",
        encoding: {
          value: { field: "revenue", type: "quantitative" },
          date: { field: "month", type: "temporal" },
        },
        options: {
          value: {
            format: { style: "currency", currency: "EUR", compact: true },
            color: "#bf452a",
          },
          label: { text: "Total sales" },
        },
        position: { x: 0, y: 0, w: 3, h: 2 },
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "orders",
        type: "kpi",
        title: "Orders",
        dataset: "sales",
        encoding: {
          value: { field: "orders", type: "quantitative" },
          date: { field: "month", type: "temporal" },
        },
        options: {
          value: { format: { style: "compact" }, color: "#17211f" },
          label: { text: "Completed orders" },
        },
        position: { x: 3, y: 0, w: 3, h: 2 },
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "customers",
        type: "kpi",
        title: "New customers",
        dataset: "sales",
        encoding: {
          value: { field: "newCustomers", type: "quantitative" },
          date: { field: "month", type: "temporal" },
        },
        options: {
          value: { format: { style: "compact" }, color: "#17211f" },
          label: { text: "First-time buyers" },
        },
        position: { x: 6, y: 0, w: 3, h: 2 },
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "region-filter",
        type: "slicer",
        title: "Filter by region",
        dataset: "allSales",
        encoding: { field: { field: "region", type: "nominal" } },
        options: { variable: "region", style: "buttons", showAll: true },
        position: { x: 9, y: 0, w: 3, h: 2 },
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "trend",
        type: "area-chart",
        title: "Revenue over time",
        dataset: "sales",
        encoding: {
          x: { field: "month", type: "temporal", title: "Month" },
          y: { field: "revenue", type: "quantitative", title: "Revenue" },
          series: { field: "region", type: "nominal", title: "Region" },
        },
        options: {
          line: { smooth: true, opacity: 0.23 },
          seriesColors,
          yAxis: { format: { style: "currency", currency: "EUR", compact: true } },
          legend: { position: "top" },
        },
        position: { x: 0, y: 2, w: 8, h: 5 },
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "regions",
        type: "bar-chart",
        title: "Revenue by region",
        dataset: "byRegion",
        encoding: {
          x: { field: "region", type: "nominal" },
          y: { field: "revenue", type: "quantitative" },
        },
        interactions: { click: { variable: "region", channel: "x" } },
        options: {
          bars: { radius: 6 },
          yAxis: { format: { style: "currency", currency: "EUR", compact: true } },
          dataLabels: { show: true, format: { style: "currency", currency: "EUR", compact: true } },
        },
        position: { x: 8, y: 2, w: 4, h: 5 },
      },
    },
    ...morePages,
  ]);
  if (!result.ok) throw new Error(result.errors.map((error) => error.message).join(" "));
  // Start history after setup so Undo only affects the visitor's edits.
  const opened = openDashboard(dashboard.document);
  if (!opened.ok) throw new Error(opened.errors[0]?.message);
  return opened.value;
}
