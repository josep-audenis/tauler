import { sum, target } from "./sales.js";

const currency = { style: "currency", currency: "USD", decimals: 0 };
const xy = { x: "month", y: "revenue" };

export const visuals = [
  {
    name: "bar",
    title: "Monthly sales",
    icon: "M3 3v18h19M7 17v-6h2v6zm5 0V4h2v13zm5 0V8h2v9z",
    description:
      "Compare monthly totals. Stack a second series to see how each region contributes.",
  },
  {
    name: "line",
    title: "Monthly sales",
    icon: "M3 3v18h19M6 15l5-7 4 4 6-8",
    description: "Follow a trend over time. March dipped before sales reached a new high in April.",
  },
  {
    name: "area",
    title: "Monthly sales",
    icon: "M3 3v18h19M6 17v-5l5-6 4 5 6-4v10zM10 17v-5m4 5v-3m4 3v-4",
    description:
      "Emphasize the size of a trend. Stack areas to compare the mix as the total changes.",
  },
  {
    name: "combo",
    title: "Sales vs. target",
    fields: { ...xy, y2: "target" },
    options: { combo: { secondaryAxis: false } },
    icon: "M3 3v18h19M7 17v-4h2v4zm6 0v-7h2v7zm6 0v-5h2v5zM6 9l8-5 6 3",
    description:
      "Layer a target line over sales columns. Both measures use the same dollar scale here.",
  },
  {
    name: "scatter",
    title: "Orders vs. sales",
    fields: { x: "orders", y: "revenue" },
    icon: "M3 3v18h19M8 15h1m2-5h1m3 3h1m2-8h1m-4 3h1m4 2h1M7 9h1",
    description:
      "Compare two measures. Each dot is one month, with order count on the horizontal axis and sales on the vertical.",
  },
  {
    name: "pie",
    title: "Sales by region",
    dataset: "regionalSales",
    fields: { category: "region", value: "revenue" },
    icon: "M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8z",
    description:
      "Compare each region’s share of total sales. Switch between a pie and a doughnut with one option.",
  },
  {
    name: "gauge",
    title: "Sales vs. target",
    fields: { value: "revenue" },
    options: { max: 180000, target: sum(target), format: currency },
    icon: "M2 17a10 10 0 1 1 20 0M12 16l5-7M3 17h3m12 0h3M12 5v2",
    description:
      "Track progress against a goal. The marker shows the six-month target, and the arc shows actual sales.",
  },
  {
    name: "kpi",
    title: "Total sales",
    fields: { value: "revenue" },
    options: { comparison: { target: sum(target) }, value: { format: currency } },
    icon: "M2 5h20v14H2zM6 14l4-4 3 3 5-5m-4 0h4v4",
    description:
      "Lead with one number. Compare it with a fixed target or the same part of the previous month, quarter or year.",
  },
  {
    name: "table",
    title: "Monthly sales",
    fields: {},
    options: { columns: ["month", "orders", "revenue", "target"] },
    icon: "M3 4h18v16H3zM3 9h18M3 14h18M10 9v11",
    description:
      "Inspect individual rows. Choose columns, set number formats and highlight values with conditional colors.",
  },
  {
    name: "matrix",
    title: "Regional sales",
    dataset: "regionalSales",
    fields: { rows: "month", columns: "region", values: "revenue" },
    options: { totals: false, colorScale: { min: "#fffefa", max: "#f49a73" } },
    icon: "M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18M10 10h4v4h-4z",
    description:
      "Pivot revenue by month and region. A color scale makes the strongest combinations easy to spot.",
  },
  {
    name: "histogram",
    title: "Order value",
    dataset: "orders",
    fields: { value: "amount" },
    options: { width: 20 },
    icon: "M3 21h19M4 21v-4h4v4M8 17v-6h4v10M12 11V4h4v17M16 9h4v12",
    description:
      "See how a number spreads. Tauler groups the rows into equal ranges, so you can use the raw data.",
  },
  {
    name: "box-plot",
    title: "Delivery time",
    dataset: "orders",
    fields: { category: "region", value: "days" },
    icon: "M3 3v18h19M9 5v3m0 6v4M6 8h6v6H6zm0 3h6M18 6v4m0 5v3M15 10h6v5h-6zm0 2h6",
    description:
      "Compare the spread of several groups. Each box holds the middle half of the rows, and dots mark outliers.",
  },
  {
    name: "funnel",
    title: "From visit to order",
    dataset: "stages",
    fields: { category: "stage", value: "visitors" },
    icon: "M2 4h20l-3 5H5zm4 7h12l-2 4H8zm3 6h6v4H9z",
    description:
      "Find the step where people leave. Labels show how many continue from each stage to the next.",
  },
  {
    name: "waterfall",
    title: "Sales to profit",
    dataset: "profit",
    fields: { category: "step", value: "amount" },
    options: { total: { label: "Profit" }, dataLabels: { show: true } },
    icon: "M3 21h19M4 21V5h3v16M9 5h3v6H9zm5 6h3v5h-3zm5 5h3v5h-3z",
    description:
      "Explain a change step by step. Rises are hollow, falls are filled and the total is striped.",
  },
  {
    name: "treemap",
    title: "Sales by product",
    dataset: "products",
    fields: { category: "category", detail: "product", value: "revenue" },
    icon: "M3 3h18v18H3zM13 3v18M13 12h8M3 15h10M17 12v9",
    description: "Compare the parts of a total. Split each part again, up to four levels deep.",
  },
  {
    name: "sunburst",
    title: "Sales by product",
    dataset: "products",
    fields: { category: "category", detail: "product", value: "revenue" },
    icon: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 2v5m0 10v5M2 12h5m12-7-3.5 3.5",
    description:
      "Show the levels of a total as rings. Click a part to zoom in, and the center to go back.",
  },
  {
    name: "sankey",
    title: "Where sales come from",
    dataset: "channels",
    fields: { from: "channel", to: "region", value: "revenue" },
    icon: "M3 3v8m0 3v7M21 3v6m0 4v8M3 5c9 0 9 1 18 1M3 9c9 0 9 8 18 8M3 18c9 0 9 1 18 1",
    description: "Follow an amount from one place to the next. Wider bands carry more.",
  },
  {
    name: "heatmap",
    title: "Visits by hour",
    dataset: "visits",
    fields: { rows: "weekday", columns: "hour", values: "visits" },
    options: { dataLabels: { show: true } },
    icon: "M3 3h5v5H3zm7 0h5v5h-5zm7 0h4v5h-4zM3 10h5v5H3zm7 0h5v5h-5zm7 0h4v5h-4zM3 17h5v4H3zm7 0h5v4h-5zm7 0h4v4h-4z",
    description: "Spot patterns across two categories. Darker cells have higher values.",
  },
  {
    name: "radar",
    title: "Supplier scores",
    dataset: "suppliers",
    fields: {
      series: "supplier",
      value: "quality",
      value2: "price",
      value3: "delivery",
      value4: "support",
      value5: "range",
    },
    options: { aggregate: "avg", max: 5 },
    icon: "M12 2l10 7.5L18 21H6L2 9.5zM12 7l5 4-2 6H8l-2-6z",
    description: "Compare a few options across three to eight measures, one shape per option.",
  },
  {
    name: "candlestick",
    title: "Coffee price",
    dataset: "prices",
    fields: { date: "day", open: "open", high: "high", low: "low", close: "close" },
    icon: "M6 3v4m0 8v4M4 7h4v8H4zM12 6v4m0 7v4M10 10h4v7h-4zM18 2v3m0 8v4M16 5h4v8h-4z",
    description:
      "Read the opening, highest, lowest and closing price of each day. Rising candles are hollow.",
  },
  {
    name: "timeline",
    title: "Supplier contracts",
    dataset: "contracts",
    fields: { label: "contract", start: "start_date", end: "end_date", series: "kind" },
    icon: "M3 3v18M6 5h9M9 10h11M6 15h7M12 20h9",
    description:
      "See what runs when, and what ends soon. A striped bar has no end date, and a line marks today.",
  },
  {
    name: "region-map",
    title: "Sales by country",
    dataset: "countries",
    fields: { location: "country", value: "revenue" },
    icon: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15",
    description:
      "Color countries by a measure. Country names and ISO codes both work, or bring your own map.",
  },
  {
    name: "pin-map",
    title: "Our shops",
    dataset: "shops",
    fields: { latitude: "lat", longitude: "lon", label: "shop", size: "revenue", series: "kind" },
    options: { labels: { show: true } },
    icon: "M12 22s7-7.5 7-12.5a7 7 0 0 0-14 0C5 14.5 12 22 12 22zm0-15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
    description: "Place rows on a map by latitude and longitude. Size each pin by a measure.",
  },
];

/** Types written with "-chart" after the name. */
const charts = [
  "bar",
  "line",
  "area",
  "combo",
  "scatter",
  "pie",
  "funnel",
  "waterfall",
  "radar",
  "candlestick",
];

// A compact, valid widget fragment for the adjacent illustration.
export function widgetJson(visual, donut) {
  const { name, title, dataset = "sales", fields = xy, options } = visual;
  const widget = {
    type: charts.includes(name) ? `${name}-chart` : name,
    title,
    dataset,
  };
  if (Object.keys(fields).length) {
    widget.encoding = Object.fromEntries(
      Object.entries(fields).map(([key, field]) => [key, { field }]),
    );
  }
  if (name === "pie") widget.options = { slices: { donut } };
  else if (options) widget.options = options;
  return JSON.stringify(widget, null, 2).replace(/\{\s+"field": ("\w+")\s+\}/g, '{ "field": $1 }');
}
