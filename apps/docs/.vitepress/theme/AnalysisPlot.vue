<script setup>
import { useId } from "vue";
import { money, regions, sales, sum } from "./sales.js";
import { countries, land } from "./world.js";

defineProps({ name: String });
const caption = useId();

const ink = "var(--ink)";
const rust = "var(--rust)";
const green = "#28534c";
const amber = "#e89a55";
const colors = [rust, green, amber];

/** A value from 0 to `max` as a height on the plots with an axis, whose baseline is at 190. */
const up = (value, max) => 190 - (value / max) * 160;

const orderSizes = [4, 11, 23, 31, 26, 17, 9, 4];

// Low, lower quartile, median, upper quartile, high and an outlier, in days.
const deliveries = [
  { name: "North", ends: [1, 2.2, 3, 4.2, 6.4], outlier: 8.6 },
  { name: "South", ends: [2, 3.6, 4.8, 5.8, 8], outlier: 9.4 },
  { name: "West", ends: [1.4, 2.6, 3.4, 5.4, 8.8] },
];

const stages = [
  ["Visits", 12400],
  ["Product views", 7900],
  ["Cart", 3100],
  ["Orders", 1354],
].map(([label, value], i, all) => ({
  label,
  value,
  kept: i ? `${((value / all[i - 1][1]) * 100).toFixed(1)}%` : "",
  half: value / 124,
  next: (all[i + 1]?.[1] ?? value * 0.7) / 124,
}));

const total = sum(sales) / 1000;
let balance = 0;
const steps = [
  ["Sales", total],
  ["Goods", -62],
  ["Shipping", -18],
  ["Returns", -11],
  ["Payroll", -37],
].map(([label, change]) => {
  const from = balance;
  balance += change;
  return { label, change, top: Math.max(from, balance), size: Math.abs(change) };
});
steps.push({ label: "Profit", top: balance, size: balance, total: true });

// Share of sales per product, within its category. The areas of the rectangles are in proportion.
const tiles = [
  { label: "Beans", share: 33, x: 4, y: 24, w: 117, h: 178, color: rust },
  { label: "Pods", share: 22, x: 124, y: 24, w: 78, h: 178, color: rust },
  { label: "Green", share: 15, x: 207, y: 24, w: 107, h: 87, color: green },
  { label: "Black", share: 10, x: 317, y: 24, w: 71, h: 87, color: green },
  { label: "Grinders", share: 20, x: 207, y: 133, w: 181, h: 69, color: amber, dark: true },
];
const groups = [
  ["Coffee", 4, 17],
  ["Tea", 207, 17],
  ["Gear", 207, 127],
];

/** Part of a ring around (195, 110), between two shares of the whole. */
function arc([from, to], inner, outer) {
  const at = (share, r) => {
    const angle = share * 2 * Math.PI - Math.PI / 2;
    return `${(195 + r * Math.cos(angle)).toFixed(1)} ${(110 + r * Math.sin(angle)).toFixed(1)}`;
  };
  const large = to - from > 0.5 ? 1 : 0;
  return `M${at(from, outer)}A${outer} ${outer} 0 ${large} 1 ${at(to, outer)}L${at(to, inner)}A${inner} ${inner} 0 ${large} 0 ${at(from, inner)}Z`;
}
const middle = ([from, to], r) => {
  const angle = (from + to) * Math.PI - Math.PI / 2;
  return { x: 195 + r * Math.cos(angle), y: 114 + r * Math.sin(angle) };
};
const rings = [
  { label: "Coffee", part: [0, 0.55], color: rust },
  { label: "Tea", part: [0.55, 0.8], color: green },
  { label: "Gear", part: [0.8, 1], color: amber, dark: true },
  { label: "Beans", part: [0, 0.33], color: rust, outer: true },
  { label: "Pods", part: [0.33, 0.55], color: rust, outer: true },
  { label: "Green", part: [0.55, 0.7], color: green, outer: true },
  { label: "Black", part: [0.7, 0.8], color: green, outer: true },
];

// Height of every band is its sales in thousands.
const flows = (() => {
  const shares = [
    [34, 20, 22],
    [25, 29, 18],
  ];
  const ends = regions.map((_, r) => 12 + r * 12 + sum(shares.flatMap((s) => s.slice(0, r))));
  return shares.flatMap((share, s) => {
    let y = 20 + s * 94;
    return share.map((size, r) => {
      const band = { size, from: y + size / 2, to: ends[r] + size / 2, color: colors[s] };
      y += size;
      ends[r] += size;
      return band;
    });
  });
})();
const places = [
  { label: "Online", x: 70, y: 20, h: 76, color: rust, left: true },
  { label: "Shops", x: 70, y: 114, h: 72, color: green, left: true },
  ...regions.map((region, r) => ({
    label: region.name,
    x: 308,
    y: 12 + r * 12 + [0, 59, 108][r],
    h: [59, 49, 40][r],
    color: "#6e7670",
  })),
];

const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const hours = [9, 11, 13, 15, 17, 19];
const visits = [
  [18, 42, 61, 48, 35, 16],
  [22, 47, 66, 58, 38, 19],
  [20, 51, 78, 64, 44, 25],
  [26, 55, 84, 79, 52, 31],
  [31, 62, 97, 88, 69, 48],
];

const measures = ["Quality", "Price", "Delivery", "Support", "Range"];
const spoke = (i, score) => {
  const angle = (i / 5) * 2 * Math.PI - Math.PI / 2;
  return [165 + score * 16 * Math.cos(angle), 116 + score * 16 * Math.sin(angle)];
};
const shape = (scores) => scores.map((s, i) => spoke(i, s).map((v) => v.toFixed(1))).join(" ");
const suppliers = [
  { name: "Acme", scores: [4.5, 3, 4, 3.4, 4.2], color: rust },
  { name: "Birch", scores: [3.1, 4.7, 3.2, 4.4, 2.8], color: green },
];

// Open, high, low and close.
const prices = [
  [20, 24, 18, 23], [23, 27, 22, 26], [26, 27, 21, 22], [22, 25, 20, 24], [24, 30, 23, 29],
  [29, 31, 26, 27], [27, 28, 22, 23], [23, 26, 21, 25], [25, 32, 24, 31], [31, 34, 29, 33],
  [33, 34, 28, 30], [30, 36, 29, 35], [35, 38, 33, 37],
];

const contracts = [
  { label: "Shop rent", from: 10, size: 270, color: green, open: true },
  { label: "Roaster lease", from: 0, size: 150, color: rust },
  { label: "Milk supply", from: 46, size: 168, color: amber },
  { label: "Delivery vans", from: 112, size: 140, color: rust },
  { label: "Bean import", from: 140, size: 106, color: amber },
];

const shades = { US: 1, DE: 0.8, ES: 0.75, IN: 0.65, FR: 0.6, BR: 0.45, JP: 0.4, CA: 0.35, AU: 0.28, ZA: 0.2 };
const shops = [
  { label: "New York", x: 115, y: 43, r: 11, color: rust },
  { label: "Barcelona", x: 197, y: 42, r: 8, color: rust },
  { label: "São Paulo", x: 145, y: 112, r: 7, color: green },
  { label: "Nairobi", x: 235, y: 88, r: 5, color: green },
  { label: "Tokyo", x: 346, y: 48, r: 7, color: green, left: true },
  { label: "Sydney", x: 359, y: 123, r: 6, color: rust, left: true },
];

const captions = {
  histogram: "Number of orders per range of order value, most between $60 and $80",
  "box-plot": `Days to deliver per region. Medians: ${deliveries.map((d) => `${d.name} ${d.ends[2]}`).join(", ")}`,
  funnel: `Funnel: ${stages.map((s) => `${s.label} ${s.value.toLocaleString("en-US")}`).join(", ")}`,
  waterfall: `From sales to profit, in thousands of dollars: ${steps.map((s) => `${s.label} ${s.change ?? s.size}`).join(", ")}`,
  treemap: `Share of sales: ${tiles.map((t) => `${t.label} ${t.share}%`).join(", ")}`,
  sunburst: `Categories inside, products outside: ${tiles.map((t) => `${t.label} ${t.share}%`).join(", ")}`,
  sankey: `Sales from online and shops to ${regions.map((r) => `${r.name} ${money(sum(r.sales))}`).join(", ")}`,
  heatmap: "Visits per weekday and hour, highest on Friday at 13:00",
  radar: "Scores of two suppliers for quality, price, delivery, support and range",
  candlestick: "Coffee price per day, rising from 20 to 37",
  timeline: `Contracts from start to end: ${contracts.map((c) => c.label).join(", ")}`,
  "region-map": "World map with sales by country, highest in the United States",
  "pin-map": `World map with shops in ${shops.map((s) => s.label).join(", ")}`,
};
</script>

<template>
  <svg viewBox="0 0 390 220" role="img" :aria-labelledby="caption">
    <title :id="caption">{{ captions[name] }}</title>
    <template v-if="name === 'histogram'">
      <g v-for="i in [0, 10, 20, 30]" :key="i" :transform="`translate(0 ${up(i, 34)})`">
        <path d="M30 0H383" class="rule" /><text x="0" y="4">{{ i }}</text>
      </g>
      <rect v-for="(count, i) in orderSizes" :key="i" class="column" :style="{ '--step': i }" :x="38 + i * 42" :y="up(count, 34)"
        width="41" :height="190 - up(count, 34)" :fill="rust" />
      <text v-for="i in [0, 2, 4, 6, 8]" :key="`at-${i}`" :x="37.5 + i * 42" y="210" text-anchor="middle">${{ i * 20 }}</text>
    </template>

    <template v-else-if="name === 'box-plot'">
      <g v-for="i in [0, 3, 6, 9]" :key="i" :transform="`translate(0 ${up(i, 10)})`">
        <path d="M30 0H383" class="rule" /><text x="0" y="4">{{ i }}d</text>
      </g>
      <g v-for="({ name: region, ends, outlier }, i) in deliveries" :key="region" class="fade" :style="{ '--step': i * 3 }"
        :transform="`translate(${95 + i * 115} 0)`" :stroke="rust" stroke-width="2">
        <path :d="`M0 ${up(ends[0], 10)}V${up(ends[1], 10)}M0 ${up(ends[3], 10)}V${up(ends[4], 10)}M-14 ${up(ends[0], 10)}H14M-14 ${up(ends[4], 10)}H14`" />
        <rect x="-28" width="56" :y="up(ends[3], 10)" :height="up(ends[1], 10) - up(ends[3], 10)" rx="2" fill="#f6ddd3" />
        <path :d="`M-28 ${up(ends[2], 10)}H28`" stroke-width="3" />
        <circle v-if="outlier" :cy="up(outlier, 10)" r="3.5" fill="none" />
        <text y="210" text-anchor="middle" stroke="none">{{ region }}</text>
      </g>
    </template>

    <template v-else-if="name === 'funnel'">
      <g v-for="(stage, i) in stages" :key="stage.label" class="fade" :style="{ '--step': i * 2 }" :transform="`translate(112 ${10 + i * 51})`">
        <path :d="`M${-stage.half} 0H${stage.half}L${stage.next} 47H${-stage.next}Z`" :fill="[rust, green, amber, '#7564a0'][i]" />
        <text x="122" y="21" class="strong">{{ stage.label }}</text>
        <text x="122" y="38">{{ stage.value.toLocaleString("en-US") }}{{ stage.kept && ` · ${stage.kept} kept` }}</text>
      </g>
    </template>

    <template v-else-if="name === 'waterfall'">
      <g v-for="i in [0, 50, 100, 150]" :key="i" :transform="`translate(0 ${up(i, 165)})`">
        <path d="M37 0H383" class="rule" /><text x="0" y="4">${{ i }}k</text>
      </g>
      <pattern id="stripes" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="5" height="5" fill="#545b57" /><path d="M0 0V5" stroke="#fffefa" stroke-width="2.5" />
      </pattern>
      <g v-for="(step, i) in steps" :key="step.label" class="fade" :style="{ '--step': i * 2 }" :transform="`translate(${69 + i * 57} 0)`">
        <rect x="-18" width="36" :y="up(step.top, 165)" :height="190 - up(step.size, 165)" stroke-width="2"
          :stroke="step.total ? '#545b57' : step.change > 0 ? green : rust" :fill="step.total ? 'url(#stripes)' : step.change > 0 ? 'none' : rust" />
        <text :y="up(step.top, 165) - 7" text-anchor="middle" class="strong">{{ step.change > 0 ? "+" : "" }}{{ step.change ?? step.size }}</text>
        <text y="210" text-anchor="middle">{{ step.label }}</text>
      </g>
    </template>

    <template v-else-if="name === 'treemap'">
      <text v-for="[label, x, y] in groups" :key="label" :x="x" :y="y" class="strong">{{ label }}</text>
      <g v-for="(tile, i) in tiles" :key="tile.label" class="fade" :style="{ '--step': i * 2 }" :class="{ light: !tile.dark }">
        <rect :x="tile.x" :y="tile.y" :width="tile.w" :height="tile.h" rx="3" :fill="tile.color" />
        <text :x="tile.x + tile.w / 2" :y="tile.y + tile.h / 2 - 2" text-anchor="middle" class="on">{{ tile.label }}</text>
        <text :x="tile.x + tile.w / 2" :y="tile.y + tile.h / 2 + 14" text-anchor="middle" class="on">{{ tile.share }}%</text>
      </g>
    </template>

    <template v-else-if="name === 'sunburst'">
      <g v-for="(ring, i) in rings" :key="ring.label" class="fade" :style="{ '--step': i }" :class="{ light: !ring.dark && !ring.outer }">
        <path :d="arc(ring.part, ring.outer ? 63 : 16, ring.outer ? 104 : 61)" :fill="ring.color" :opacity="ring.outer ? .45 : 1" stroke="#fffefa" stroke-width="2" />
        <text v-bind="middle(ring.part, ring.outer ? 83 : 39)" text-anchor="middle" class="on">{{ ring.label }}</text>
      </g>
    </template>

    <template v-else-if="name === 'sankey'">
      <path v-for="(flow, i) in flows" :key="i" class="fade" :style="{ '--step': i }" fill="none" opacity=".32" :stroke="flow.color" :stroke-width="flow.size"
        :d="`M81 ${flow.from}C195 ${flow.from} 195 ${flow.to} 309 ${flow.to}`" />
      <g v-for="place in places" :key="place.label">
        <rect :x="place.x" :y="place.y" width="12" :height="place.h" rx="3" :fill="place.color" />
        <text :x="place.x + (place.left ? -8 : 20)" :y="place.y + place.h / 2 + 4" :text-anchor="place.left ? 'end' : 'start'" class="strong">{{ place.label }}</text>
      </g>
    </template>

    <template v-else-if="name === 'heatmap'">
      <g v-for="(row, y) in visits" :key="y" class="fade" :style="{ '--step': y * 2 }" :transform="`translate(0 ${6 + y * 38})`">
        <text y="22">{{ days[y] }}</text>
        <g v-for="(value, x) in row" :key="x" :transform="`translate(${40 + x * 58} 0)`" :class="{ light: value > 75 }">
          <rect width="55" height="35" rx="4" :fill="rust" :opacity="value / 100" />
          <text x="27.5" y="22" text-anchor="middle" class="on">{{ value }}</text>
        </g>
      </g>
      <text v-for="(hour, x) in hours" :key="hour" :x="67.5 + x * 58" y="213" text-anchor="middle">{{ hour }}:00</text>
    </template>

    <template v-else-if="name === 'radar'">
      <polygon v-for="level in [1, 2, 3, 4, 5]" :key="level" :points="shape(measures.map(() => level))" class="web" />
      <path v-for="(measure, i) in measures" :key="measure" :d="`M165 116L${spoke(i, 5).join(' ')}`" class="web" />
      <text v-for="(measure, i) in measures" :key="`${measure}-name`" :x="spoke(i, 5.6)[0]" :y="spoke(i, 5.6)[1] + 4"
        :text-anchor="['middle', 'start', 'start', 'end', 'end'][i]">{{ measure }}</text>
      <g v-for="(supplier, i) in suppliers" :key="supplier.name" class="fade" :style="{ '--step': i * 4 }">
        <polygon :points="shape(supplier.scores)" :stroke="supplier.color" :fill="supplier.color" fill-opacity=".15" stroke-width="2.5" stroke-linejoin="round" />
        <rect x="322" :y="18 + i * 24" width="11" height="11" rx="2" :fill="supplier.color" />
        <text x="341" :y="28 + i * 24">{{ supplier.name }}</text>
      </g>
    </template>

    <template v-else-if="name === 'candlestick'">
      <g v-for="i in [20, 25, 30, 35, 40]" :key="i" :transform="`translate(0 ${up(i - 15, 26)})`">
        <path d="M30 0H383" class="rule" /><text x="0" y="4">{{ i }}</text>
      </g>
      <g v-for="([open, high, low, close], i) in prices" :key="i" class="fade" :style="{ '--step': i }" :transform="`translate(${50 + i * 26.5} 0)`"
        :stroke="close > open ? green : rust" stroke-width="2">
        <path :d="`M0 ${up(high - 15, 26)}V${up(low - 15, 26)}`" />
        <rect x="-7" width="14" :y="up(Math.max(open, close) - 15, 26)" :height="190 - up(Math.abs(close - open), 26)" :fill="close > open ? '#fffefa' : rust" />
        <text v-if="i % 4 === 0" y="210" text-anchor="middle" stroke="none">Jun {{ i + 1 }}</text>
      </g>
    </template>

    <template v-else-if="name === 'timeline'">
      <g v-for="(month, i) in ['Jan', 'Apr', 'Jul', 'Oct']" :key="month" :transform="`translate(${100 + i * 72} 0)`">
        <path d="M0 24V214" class="rule" /><text y="14">{{ month }}</text>
      </g>
      <pattern id="open-end" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="7" height="7" :fill="green" /><path d="M0 0V7" stroke="#a9bab4" stroke-width="5" />
      </pattern>
      <g v-for="(bar, i) in contracts" :key="bar.label" :transform="`translate(0 ${38 + i * 36})`">
        <text y="13">{{ bar.label }}</text>
        <path v-if="bar.open" class="stretch" :d="`M${100 + bar.from} 0H${92 + bar.from + bar.size}L${100 + bar.from + bar.size} 8.5L${92 + bar.from + bar.size} 17H${100 + bar.from}Z`" fill="url(#open-end)" />
        <rect v-else class="stretch" :style="{ '--step': i }" :x="100 + bar.from" :width="bar.size" height="17" rx="4" :fill="bar.color" />
      </g>
      <path d="M282 24V214" :stroke="ink" stroke-width="2" />
      <text x="282" y="14" text-anchor="middle" class="strong">Today</text>
    </template>

    <g v-else transform="translate(0 22)">
      <path :d="land" class="land" />
      <path v-for="(outline, code) in countries" :key="code" :d="outline" class="fade" :class="{ land: name === 'pin-map' }"
        :style="{ '--step': 2 }" :fill="name === 'pin-map' ? undefined : rust" :fill-opacity="name === 'pin-map' ? 1 : shades[code]" stroke="#fffefa" stroke-width=".5" />
      <template v-if="name === 'pin-map'">
        <g v-for="(shop, i) in shops" :key="shop.label" class="fade" :style="{ '--step': i * 2 }" :transform="`translate(${shop.x} ${shop.y})`">
          <circle :r="shop.r" :fill="shop.color" fill-opacity=".85" stroke="#fffefa" stroke-width="1.5" />
          <text :x="shop.left ? -shop.r - 4 : shop.r + 4" y="4" :text-anchor="shop.left ? 'end' : 'start'" class="strong halo">{{ shop.label }}</text>
        </g>
      </template>
    </g>
  </svg>
</template>

<style scoped>
text { font-size: 12px; fill: var(--muted); }
.strong, .on { fill: var(--ink); font-weight: 550; }
.light .on { fill: #fffefa; }
.halo { paint-order: stroke; stroke: #fffefa; stroke-width: 3px; stroke-linejoin: round; }
.rule { stroke: var(--line); stroke-dasharray: 3 3; }
.web { fill: none; stroke: var(--line); }
.land { fill: #dfe0d9; stroke: #fffefa; stroke-width: .5; }
@media (prefers-reduced-motion: no-preference) {
  @keyframes rise { from { transform: scaleY(0); } }
  @keyframes widen { from { transform: scaleX(0); } }
  @keyframes appear { from { opacity: 0; } }
  .column, .stretch { transform-box: fill-box; transform-origin: bottom left; }
  .column { animation: rise .6s cubic-bezier(.22,1,.36,1) calc(var(--step)*45ms) backwards; }
  .stretch { animation: widen .6s cubic-bezier(.22,1,.36,1) calc(var(--step, 0)*60ms) backwards; }
  .fade { animation: appear .4s ease-out calc(var(--step)*50ms) backwards; }
}
</style>
