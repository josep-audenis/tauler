/**
 * Sample tables of a made-up coffee company, for the demo and the "Sample data" button. Together
 * they have the right shape of data for every built-in visual.
 */

/** The same "random" numbers on every visit (Park and Miller), so documents and tests are stable. */
let seed = 2026;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
/** Around 0, mostly between -1 and 1. */
const spread = () => random() + random() + random() + random() - 2;
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T;
const round = (value: number, digits = 0) => Number(value.toFixed(digits));
const day = (offset: number) => new Date(Date.UTC(2026, 0, 1 + offset)).toISOString().slice(0, 10);

/** Turns lists of values into rows, to keep the tables below readable. */
const table = (fields: string[], rows: unknown[][]) =>
  rows.map((row) => Object.fromEntries(fields.map((field, i) => [field, row[i] ?? null])));

const regions = [
  { name: "North", base: 47000, countries: ["Germany", "Sweden", "Netherlands", "Canada"] },
  { name: "South", base: 34000, countries: ["Spain", "Italy", "Brazil", "Australia"] },
  { name: "West", base: 27000, countries: ["France", "United Kingdom", "United States", "Mexico"] },
];

// Two years, so a KPI can compare a month with the same one a year before.
const sales = Array.from({ length: 24 }, (_, m) =>
  regions.map(({ name, base }) => {
    const revenue = round(base * (1 + m * 0.015) * (1 + spread() * 0.08));
    return {
      month: new Date(Date.UTC(2025, m, 1)).toISOString().slice(0, 10),
      region: name,
      revenue,
      orders: round(revenue / (200 + spread() * 20)),
      newCustomers: round(100 + spread() * 35),
    };
  }),
).flat();

const products = [
  { category: "Coffee", product: "Beans", price: 60 },
  { category: "Coffee", product: "Capsules", price: 85 },
  { category: "Coffee", product: "Pods", price: 70 },
  { category: "Tea", product: "Green", price: 45 },
  { category: "Tea", product: "Black", price: 38 },
  { category: "Equipment", product: "Grinders", price: 120 },
  { category: "Equipment", product: "Kettles", price: 75 },
];

const orders = Array.from({ length: 600 }, (_, i) => {
  // One per region first, so charts list them in this order. Then more in the first ones.
  const r = i < 3 ? i : Math.floor(random() ** 1.3 * 3);
  const { name, countries } = regions[r] as (typeof regions)[number];
  const { category, product, price } = pick(products);
  return {
    date: day(Math.floor(i * 0.4)),
    region: name,
    country: countries[Math.floor(random() ** 1.6 * countries.length)] as string,
    channel: pick(["Online", "Online", "Shops", "Partners"]),
    category,
    product,
    amount: round(Math.max(8, price * (1 + spread() * 0.6)), 2),
    // Now and then a parcel is stuck: the outliers of a box plot.
    deliveryDays: round(Math.max(0.5, 3 + r * 0.8 + spread() * 1.5) + (random() > 0.98 ? 6 : 0), 1),
  };
});

const visits = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].flatMap((weekday, d) =>
  [8, 10, 12, 14, 16, 18, 20].map((hour) => {
    const peak = d < 5 ? 13 : 17;
    return {
      weekday,
      hour: `${String(hour).padStart(2, "0")}:00`,
      visits: round(40 + 160 * Math.exp(-((hour - peak) ** 2) / 14) + random() * 30),
    };
  }),
);

let price = 182;
const prices = Array.from({ length: 45 }, (_, i) => i)
  // The market closes at the weekend.
  .filter((i) => ![0, 6].includes(new Date(Date.UTC(2026, 5, 1 + i)).getUTCDay()))
  .map((i) => {
    const open = price;
    const close = open + spread() * 6 - 0.4;
    price = close;
    return {
      day: new Date(Date.UTC(2026, 5, 1 + i)).toISOString().slice(0, 10),
      open: round(open, 1),
      high: round(Math.max(open, close) + random() * 3, 1),
      low: round(Math.min(open, close) - random() * 3, 1),
      close: round(close, 1),
    };
  });

/** By name, in the order the datasets are listed: new visuals start with the first one. */
export const samples = {
  sales,
  orders,
  visits,
  checkout: table(
    ["stage", "visitors"],
    [
      ["Visits", 12400],
      ["Product views", 7900],
      ["Cart", 3100],
      ["Checkout", 2050],
      ["Orders", 1354],
    ],
  ),
  profit: table(
    ["step", "thousands"],
    [
      ["Sales", 1130],
      ["Returns", -42],
      ["Goods", -465],
      ["Shipping", -118],
      ["Grants", 35],
      ["Payroll", -310],
    ],
  ),
  suppliers: table(
    ["supplier", "quality", "price", "delivery", "support", "range"],
    [
      ["Acme", 4.5, 3, 4, 3.4, 4.2],
      ["Birch", 3.1, 4.7, 3.2, 4.4, 2.8],
      ["Cedar", 3.9, 3.8, 4.6, 2.9, 3.5],
    ],
  ),
  prices,
  contracts: table(
    ["contract", "kind", "start", "end"],
    [
      ["Shop rent", "Space", "2025-09-01", null],
      ["Roaster lease", "Equipment", "2026-01-10", "2026-08-30"],
      ["Milk supply", "Goods", "2026-03-01", "2026-11-15"],
      ["Delivery vans", "Equipment", "2026-05-15", "2027-04-30"],
      ["Bean import", "Goods", "2026-06-01", "2027-05-31"],
      ["Cleaning", "Space", "2026-07-01", "2027-06-30"],
    ],
  ),
  shops: table(
    ["shop", "kind", "lat", "lon", "revenue"],
    [
      ["Barcelona", "Own", 41.4, 2.2, 212000],
      ["Berlin", "Own", 52.5, 13.4, 248000],
      ["New York", "Own", 40.7, -74, 305000],
      ["Mexico City", "Partner", 19.4, -99.1, 96000],
      ["São Paulo", "Partner", -23.5, -46.6, 131000],
      ["Sydney", "Partner", -33.9, 151.2, 118000],
    ],
  ),
};
