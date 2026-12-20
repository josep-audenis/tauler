<script setup>
import { computed, ref } from "vue";
import SalesPlot from "./SalesPlot.vue";
import { visuals, widgetJson } from "./visuals.js";

const current = ref(visuals[0]);
const donut = ref(true);
const snippet = computed(() => {
  const [opening, type, ...body] = widgetJson(current.value, donut.value).split("\n");
  return { opening, type, body: body.join("\n") };
});
</script>

<template>
  <div class="gallery">
    <div class="gallery-intro">
      <h2 id="chart-title">One report, <em>many views.</em></h2>
      <p>Pick any of the {{ visuals.length }} visuals to see it with sample sales data. Each widget stores its fields and formatting in JSON, so you can see exactly what changes.</p>
    </div>
    <div class="specimen">
      <fieldset aria-label="Chart type" class="picker">
        <button v-for="(visual,i) in visuals" :key="visual.name" type="button" :aria-pressed="current.name === visual.name"
          :style="{ '--step': i }"
          @click="current = visual">
          <svg width="26" height="26" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path :d="visual.icon" /></svg>
          {{ visual.name === 'kpi' ? 'KPI' : visual.name.replace('-', ' ') }}
        </button>
      </fieldset>
      <div class="panes">
        <div class="plot">
          <div class="plot-heading">
            <h3>{{ current.title }}</h3>
            <button type="button" class="toggle" v-if="current.name === 'pie'" :aria-pressed="donut" @click="donut = !donut">Doughnut</button>
            <span class="legend" v-else-if="current.name === 'combo'">— Target</span>
          </div>
          <SalesPlot :name="current.name" :donut="donut" />
          <p aria-live="polite">{{ current.description }}</p>
        </div>
        <div class="source">
          <span class="eyebrow">dashboard.json &nbsp; / &nbsp; widgets</span>
          <pre :key="snippet.type"><code>{{ snippet.opening }}
<span class="changed">{{ snippet.type }}</span>
{{ snippet.body }}</code></pre>
          <a class="chapter-link" href="/guide/documents">Explore the document format <span aria-hidden="true">→</span></a>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.gallery-intro {
  display:flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.25rem 3rem;
  margin-bottom: 2.5rem;
}
.gallery-intro p {
  width: 40%;
  font-size: clamp(1rem, 1.25vw, 1.125rem);
}
.specimen {
  border: 1px solid var(--line);
  border-radius: .75rem;
  overflow: hidden;
  background: #fffefa;
}
.picker {
  display: grid;
  grid-template-columns: repeat(12,minmax(0,1fr));
  border-bottom: 1px solid var(--line);
}
button {
  background: transparent;
  cursor: pointer;
  font-weight: 500;
  color: var(--muted);
  font-size: .875rem;
  text-transform: capitalize;
}
.picker button {
  display: grid;
  justify-items: center;
  padding: 1rem 0 .85rem;
  gap: .5rem;
}
button:hover { background: var(--paper); color: var(--ink); }
button[aria-pressed="true"] { background: #f9ede5; color: #a8371f; }
.picker button:focus-visible { outline-offset: -4px; }
.picker button[aria-pressed="true"] { box-shadow: inset 0 -2px var(--rust); }
.panes {
  display:grid;
  grid-template-columns: 1.15fr 1fr;
}
.panes > div {
  padding: clamp(1.25rem,3vw,3rem);
  min-width: 0;
  display: flex;
  flex-direction:column;
  justify-content: space-between;
  gap: 1.5rem;
}
.plot-heading {
  display:flex;
  align-items: center;
  justify-content:space-between;
  min-height: 2rem;
  gap: .5rem;
}
h3 { font-weight: 560; font-size: clamp(1.125rem,1.65vw,1.5rem); letter-spacing: -.045em; }
.toggle { padding:.3rem .6rem; border: 1px solid currentColor; border-radius:.4rem; }
.legend { font-size: .875rem; white-space: nowrap; }
.plot p { min-height: 4.8em; font-size: clamp(.9375rem,1.14vw,1.05rem); }
.source { background: #efefe9; }
pre {
  font-size: clamp(.8125rem, 1.1vw, 1rem);
  letter-spacing: -.02em;
  line-height: 1.55;
  overflow: auto;
  min-height: 18.6em;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.changed { color: #a8371f; font-weight: 600; }
@media (max-width: 56rem) {
  .gallery-intro { display: grid; margin-bottom:1.75rem; }
  .gallery-intro p { width:auto; }
  .panes { grid-template-columns: 1fr; }
  pre { min-height: 14em; }
}
@media (max-width: 47rem) {
  .picker { grid-template-columns: repeat(4,minmax(0,1fr)); }
  .picker button { padding: .8rem 0; gap: .375rem; font-size: .75rem; }
  .picker svg { width: 21px; height: 21px; }
  .panes > div { gap: 1rem; padding: 1rem; }
  .toggle { font-size: .75rem; }
  pre { font-size: clamp(.72rem, 3.25vw, .875rem); }
}
@media (prefers-reduced-motion: no-preference) {
  @keyframes update-line { from { background: #f4c2a8; } }
  .changed { animation: update-line .85s ease-out; }
  button, button svg { transition: color .25s, background-color .25s, transform .3s; }
  button:hover svg { transform: translateY(-3px); }
}
</style>
