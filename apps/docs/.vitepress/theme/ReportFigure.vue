<script setup>
import { computed, ref } from "vue";
import { money, months, regions, sales, sum } from "./sales.js";

const selected = ref(null);
const values = computed(() => selected.value?.sales ?? sales);
const points = computed(() => values.value.map((v, i) => `${i * 80 + 20} ${115 - v / 350}`).join(" L"));
</script>

<template>
  <div class="report-figure">
    <div class="report-head">
      <div>
        <div class="eyebrow">Total sales</div>
        <div role="status" aria-atomic="true">
          <strong :key="selected?.name">{{ money(sum(values)) }}</strong>
          <span>{{ selected?.name ?? 'All regions' }}</span>
        </div>
      </div>
      <button type="button" class="reset" :disabled="!selected" @click="selected = null">Clear filter</button>
    </div>
    <svg viewBox="0 0 440 150" role="img" aria-labelledby="region-caption">
      <title id="region-caption">Monthly revenue for {{ selected?.name ?? 'all regions' }}. {{ months.map((m,i) => `${m} ${money(values[i])}`).join(', ') }}</title>
      <defs>
        <linearGradient id="sales-tint" x2="0" y2="1">
          <stop :stop-color="selected?.color ?? '#bc4125'" stop-opacity=".3" />
          <stop offset="1" :stop-color="selected?.color ?? '#bc4125'" stop-opacity="0" />
        </linearGradient>
      </defs>
      <path v-for="i in 4" :key="i" :d="`M0 ${i*30-5}h440`" stroke="var(--line)" stroke-dasharray="3 4" />
      <path :d="`M${points} L420 115 H20 Z`" fill="url(#sales-tint)" />
      <path :d="`M${points}`" :stroke="selected?.color ?? '#bc4125'" stroke-width="2.5" stroke-linejoin="round" fill="none" />
      <g v-for="(month,i) in months" :key="month" :transform="`translate(${i * 80 + 20} 0)`">
        <circle :cy="115-values[i]/350" r="4" fill="var(--paper)" stroke-width="2" :stroke="selected?.color ?? '#bc4125'" />
        <text y="140" text-anchor="middle" fill="var(--muted)" font-size="12">{{ month }}</text>
      </g>
    </svg>
    <fieldset aria-label="Filter sales by region">
      <button v-for="region in regions" :key="region.name" type="button"
        :aria-pressed="selected?.name === region.name" :class="{ dim: selected && selected.name !== region.name }"
        @click="selected = selected?.name === region.name ? null : region">
        {{ region.name }}
        <span class="track"><span :style="{background: region.color, width: `${sum(region.sales)/600}%`}" /></span>
        {{ money(sum(region.sales)) }}
      </button>
    </fieldset>
  </div>
</template>

<style scoped>
.report-figure {
  border: 1px solid var(--line);
  background: #fffefa;
  padding: clamp(1.25rem, 3vw, 2.5rem);
  border-radius: .75rem;
  font-variant-numeric: tabular-nums;
}
.report-head {
  display:flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap:wrap;
  gap:.5rem;
}
strong {
  display:block;
  line-height: 1.25;
  font-size:clamp(2rem, 3.2vw, 3rem);
  font-weight:550;
  letter-spacing:-.06em;
}
.report-head span { color:var(--muted); font-size:.9375rem; }
svg { margin: 1.25rem 0 1.5rem; width:100%; }
button { cursor:pointer; font-weight:500; font-size:.9375rem; }
.reset { color:var(--rust); min-height:2.5rem; font-size:.875rem; }
.reset:disabled { cursor:default; color:var(--muted); }
fieldset { padding-top: 1rem; border-top: 1px solid var(--line); }
fieldset button {
  display:grid;
  grid-template-columns: 3.75rem 1fr auto;
  align-items:center;
  gap: 1rem;
  width:100%;
  text-align:left;
  min-height:2.875rem;
}
fieldset button:hover, button[aria-pressed="true"] { color:var(--rust); }
.track { background:var(--paper); }
.track span { display:block; height:1rem; border-radius:2px; transform-origin:left; }
.dim .track span { opacity:.3; }
@media (max-width: 32rem) {
  fieldset button { font-size:.875rem; gap:.625rem; grid-template-columns: 3rem 1fr auto; }
  text { font-size: 17px; }
}
@media (prefers-reduced-motion: no-preference) {
  @keyframes roll-in { from { opacity:.15; transform:translateY(.25em); } }
  strong { animation: roll-in .4s ease-out; }
  path { transition:d .6s var(--ease), stroke .3s; }
  circle { transition:cy .6s var(--ease), stroke .3s; }
  .track span { transition: opacity .3s, transform .65s var(--ease); transform:scaleX(var(--track-scale, 1)); }
  button:hover .track span { transform: scaleY(1.25); }
}
</style>
