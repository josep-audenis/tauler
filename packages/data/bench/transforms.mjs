// Throughput of the in-memory transform pipeline on 100k rows (the engine's default row limit).
// Run: pnpm bench (builds first). Numbers depend on the machine; compare runs on the same one.

import { performance } from "node:perf_hooks";
import { applyTransforms, fromRows } from "../dist/index.js";

const ROWS = 100_000;
const regions = ["north", "south", "east", "west"];
const frame = fromRows(
  Array.from({ length: ROWS }, (_, i) => ({
    id: i,
    region: regions[i % 4],
    month: `2026-${String((i % 12) + 1).padStart(2, "0")}-01`,
    revenue: (i * 7919) % 1000,
    cost: (i * 104729) % 700,
    customer: `c${i % 5000}`,
  })),
);
const customers = fromRows(
  Array.from({ length: 5000 }, (_, i) => ({
    customer: `c${i}`,
    segment: i % 3 ? "smb" : "enterprise",
  })),
);
const run = (transforms) => () => {
  applyTransforms(frame, transforms, { datasets: { customers }, maxRows: 1_000_000 });
};

const cases = [];
const bench = (name, fn) => cases.push([name, fn]);
bench("filter", run([{ type: "filter", field: "region", operator: "eq", value: "north" }]));
bench("sort", run([{ type: "sort", by: [{ field: "revenue", order: "desc" }, { field: "id" }] }]));
bench(
  "aggregate (group by region, month)",
  run([
    {
      type: "aggregate",
      groupBy: ["region", "month"],
      measures: [
        { field: "revenue", operation: "sum", as: "revenue" },
        { operation: "count", as: "rows" },
      ],
    },
  ]),
);
bench(
  "calculate",
  run([
    {
      type: "calculate",
      as: "margin",
      expression: "if(revenue > 0, round((revenue - cost) / revenue, 2), null)",
    },
  ]),
);
bench(
  "join (5k-row dimension)",
  run([{ type: "join", dataset: "customers", on: [{ left: "customer", right: "customer" }] }]),
);

/** Median of timed runs after a warm-up, so JIT and GC noise matter less. */
function measure(fn, runs = 15) {
  for (let i = 0; i < 3; i++) fn();
  const times = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    fn();
    times.push(performance.now() - start);
  }
  return times.sort((a, b) => a - b)[Math.floor(runs / 2)];
}

console.log(
  `Transforms on ${ROWS.toLocaleString("en")} rows (median of 15 runs, Node ${process.version})`,
);
for (const [name, fn] of cases)
  console.log(`  ${name.padEnd(36)} ${measure(fn).toFixed(1).padStart(8)} ms`);
