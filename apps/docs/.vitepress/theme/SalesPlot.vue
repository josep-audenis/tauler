<script setup>
import { computed } from "vue";
import AnalysisPlot from "./AnalysisPlot.vue";
import { money, months, orders, regions, sales, sum, target } from "./sales.js";

const props = defineProps({ name: String, donut: Boolean });
const total = sum(sales);
const goal = sum(target);
const arc = (value) => `${value / 1800} 100`;
const line = (values) => values.map((v, i) => `${64 + i * 58},${190 - v / 250}`).join(" ");
const slices = regions.map((region, index) => ({
  ...region,
  percent: (sum(region.sales) / total) * 100,
  offset: (-sum(regions.slice(0, index).map((r) => sum(r.sales))) / total) * 100,
}));
const rows = computed(() => months.map((month, i) => props.name === "table"
  ? [month, orders[i], money(sales[i]), money(target[i])]
  : [month, ...regions.map((r) => money(r.sales[i]))]));
</script>

<template>
  <div class="drawing" :key="name">
    <table v-if="name === 'table' || name === 'matrix'">
      <thead>
        <tr>
          <th>Month</th>
          <th v-for="field in name === 'table' ? ['Orders','Revenue','Target'] : regions.map(r => r.name)" :key="field">{{ field }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row,i) in rows" :key="row[0]" :style="{ '--step': i }">
          <td v-for="(value,j) in row" :key="j" :style="name === 'matrix' && j ? {background: `rgb(238 97 53 / ${(regions[j-1].sales[i]-3000)/21500})`} : {}">{{ value }}</td>
        </tr>
      </tbody>
    </table>

    <div v-else-if="name === 'kpi'" class="value">
      <strong>{{ money(total) }}</strong>
      <p>+{{ money(total - goal) }} above target</p>
    </div>

    <svg v-else-if="name === 'gauge'" viewBox="0 0 390 220" role="img" aria-labelledby="dial-caption">
      <title id="dial-caption">Sales {{ money(total) }} against a {{ money(goal) }} target</title>
      <g fill="none" stroke-width="26">
        <path d="M66 158a129 129 0 0 1 258 0" stroke="#e9e9e2" />
        <path class="draw" d="M66 158a129 129 0 0 1 258 0" pathLength="100" :stroke-dasharray="arc(total)" stroke="var(--rust)" />
      </g>
      <path d="M195 8v44" stroke="var(--ink)" stroke-width="3" :transform="`rotate(${goal / 1000 - 90} 195 158)`" />
      <text x="195" y="146" text-anchor="middle" class="total">{{ money(total) }}</text>
      <text x="195" y="187" text-anchor="middle">Target {{ money(goal) }}</text>
    </svg>

    <svg v-else-if="name === 'pie'" viewBox="0 0 390 220" role="img" aria-labelledby="pie-caption">
      <title id="pie-caption">Sales by region. {{ slices.map(s => `${s.name} ${money(sum(s.sales))}`).join(', ') }}</title>
      <g transform="translate(111 110) rotate(-90)" fill="none">
        <circle v-for="slice in slices" :key="slice.name" class="slice" pathLength="100"
          :r="donut ? 70 : 46" :stroke="slice.color" :stroke-width="donut ? 44 : 92"
          :stroke-dasharray="`${slice.percent} 100`" :stroke-dashoffset="slice.offset" />
      </g>
      <g v-for="(slice,i) in slices" :key="slice.name" :transform="`translate(230 ${68 + i*42})`">
        <rect y="-10" width="11" height="11" rx="2" :fill="slice.color" />
        <text x="22">{{ slice.name }}</text>
        <text x="150" text-anchor="end">{{ slice.percent.toFixed(1) }}%</text>
      </g>
    </svg>

    <svg v-else-if="['bar', 'line', 'area', 'combo', 'scatter'].includes(name)" viewBox="0 0 390 220" role="img" aria-labelledby="monthly-caption">
      <title id="monthly-caption">Monthly sales, {{ name }} chart. January to June, in dollars: {{ sales.join(', ') }}.
        {{ name === 'combo' ? `Targets: ${target.join(', ')}` : name === 'scatter' ? `Orders: ${orders.join(', ')}` : '' }}
      </title>
      <g v-for="i in [0, 10, 20, 30, 40]" :key="i" :transform="`translate(0 ${190 - i*4})`">
        <path d="M37 0H383" stroke="var(--line)" stroke-dasharray="3 3" />
        <text x="0" y="4">${{ i }}k</text>
      </g>
      <polygon v-if="name === 'area'" class="shade" :points="`${line(sales)} 354,190 64,190`" fill="var(--rust)" opacity=".18" />
      <polyline v-if="name === 'line' || name === 'area'" class="draw" pathLength="100" stroke-dasharray="100" :points="line(sales)" stroke="var(--rust)" stroke-width="2.5" fill="none" />
      <g v-for="(value,i) in sales" :key="i" :transform="`translate(${64 + i*58} 190)`" :style="{ '--step': i }">
        <rect v-if="name === 'bar' || name === 'combo'" class="column" x="-16" :y="-value/250" width="32" :height="value/250" rx="2" fill="var(--rust)" />
        <circle v-else-if="name === 'scatter'" class="point" :cx="(orders[i] - 100)*1.16 - i*58" :cy="-value/250" r="6" fill="var(--rust)" />
        <circle v-else class="point" :cy="-value/250" r="4" fill="white" stroke="var(--rust)" stroke-width="2" />
        <text y="20" text-anchor="middle">{{ name === 'scatter' ? 100+i*50 : months[i] }}</text>
      </g>
      <polyline v-if="name === 'combo'" class="draw" pathLength="100" stroke-dasharray="100" :points="line(target)" stroke="var(--ink)" stroke-width="2.5" fill="none" />
    </svg>

    <AnalysisPlot v-else :name="name" />
  </div>
</template>

<style scoped>
.drawing {
  display: grid;
  align-items: center;
  font-variant-numeric: tabular-nums;
  min-height: 16rem;
}
svg { width: 100%; }
text { font-size: 12px; fill: var(--muted); }
.total { font-size: 34px; font-weight: 550; letter-spacing: -.05em; fill: var(--ink); }
.value { text-align: center; }
.value strong {
  font-size: clamp(2.5rem, 5vw, 5rem);
  font-weight: 550;
  letter-spacing: -.06em;
}
table { width: 100%; font-size: clamp(.85rem,1.05vw,1rem); }
th, td { padding: .5em .35em; text-align: right; border-bottom: 1px solid var(--line); }
th:first-child, td:first-child { text-align: left; }
@media (max-width: 32rem) {
  .drawing { min-height: 12rem; }
  table { font-size: clamp(.66rem, 3vw, .875rem); }
  text { font-size: 14px; }
}
@media (prefers-reduced-motion: no-preference) {
  .slice { transition: r .45s, stroke-width .45s; }
  @keyframes trace { from { stroke-dashoffset: 100; } }
  @keyframes grow { from { transform: scaleY(0); } }
  @keyframes bloom { from { opacity: 0; transform: scale(.85); } }
  @keyframes appear { from { opacity: 0; } }
  .column {
    transform-origin: bottom;
    transform-box: fill-box;
    animation: grow .6s cubic-bezier(.22,1,.36,1) calc(var(--step)*55ms) backwards;
    animation-play-state: var(--play-plot, running);
  }
  .point, .value, .slice {
    transform-box: fill-box;
    transform-origin: center;
    animation: bloom .45s ease-out calc(var(--step,0)*90ms) backwards;
  }
  .shade, tr { animation: appear .5s ease-out calc(var(--step,0)*50ms) backwards; }
  .draw { animation: trace .8s cubic-bezier(.33,0,.24,1) backwards; }
}
</style>
