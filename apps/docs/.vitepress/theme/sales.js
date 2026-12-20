// The same six months of sample data drive the gallery and the linked report.
export const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
export const regions = [
  { name: "North", sales: [6000, 9000, 5000, 12000, 11000, 16000], color: "#bc4125" },
  { name: "South", sales: [5000, 6000, 9000, 10000, 8000, 11000], color: "#28534c" },
  { name: "West", sales: [3000, 8000, 4000, 8000, 7000, 10000], color: "#e89a55" },
];
export const sum = (values) => values.reduce((a, b) => a + b, 0);
export const sales = months.map((_, i) => sum(regions.map((r) => r.sales[i])));
export const orders = [112, 220, 184, 238, 275, 325];
export const target = [16000, 18000, 22000, 25000, 29000, 34000];
export const money = (value) => `$${value.toLocaleString("en-US")}`;
