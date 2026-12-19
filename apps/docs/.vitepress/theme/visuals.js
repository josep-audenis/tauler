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
];

// A compact, valid widget fragment for the adjacent illustration.
export function widgetJson(visual, donut) {
  const { name, title, dataset = "sales", fields = xy, options } = visual;
  const widget = {
    type: ["gauge", "kpi", "matrix", "table"].includes(name) ? name : `${name}-chart`,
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
