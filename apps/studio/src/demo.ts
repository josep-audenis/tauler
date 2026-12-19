import { createDashboard, type Dashboard, openDashboard } from "@tauler/core";

/** Built-in data keeps the public demo useful without touching a visitor's browser storage. */
export const DEMO_CONNECTION = "demo:revenue";

export const DEMO_CSV = `month,region,revenue,orders,newCustomers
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
        palette: ["#bf452a", "#234641", "#da9748"],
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
          newCustomers: { group: "Metrics", hint: "First-time customers" },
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
          seriesColors: { North: "#bf452a", South: "#234641", West: "#da9748" },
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
  ]);
  if (!result.ok) throw new Error(result.errors.map((error) => error.message).join(" "));
  // Start history after setup so Undo only affects the visitor's edits.
  const opened = openDashboard(dashboard.document);
  if (!opened.ok) throw new Error(opened.errors[0]?.message);
  return opened.value;
}
