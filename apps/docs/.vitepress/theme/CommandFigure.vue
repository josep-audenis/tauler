<script setup>
import { ref } from "vue";
import { sales } from "./sales.js";

const command = { type: "widget.changeType", payload: { id: "sales", type: "line-chart" } };
const actions = { Original: "Preview", "Preview only": "Apply", Applied: "Undo", Undone: "Preview" };
const points = sales.map((v,i) => `${14+i*28},${64-v/650}`).join(" ");
const busy = ref(false);
const error = ref("");
const chart = ref("bar-chart");
const status = ref("Original");
let dashboard;

async function createExample() {
  const { openDashboard } = await import("@tauler/core");
  const result = openDashboard({
    schemaVersion: 1,
    id: "sample",
    metadata: { title: "Sales report" },
    sources: { rows: { adapter: "csv", connectionRef: "sales" } },
    datasets: { monthly: { source: "rows" } },
    widgets: { sales: {
      type: "bar-chart", title: "Monthly sales", dataset: "monthly",
      encoding: { x: { field: "month" }, y: { field: "revenue" } }
    } },
    layout: { type: "grid", columns: 12, rowHeight: 80, items: [{widgetId:"sales", x:0, y:0, w:6, h:4}] }
  });
  if (!result.ok) throw new Error(result.errors[0].message);
  return result.value;
}

async function advance() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    dashboard ??= await createExample();
    if (dashboard.canUndo) {
      dashboard.undo();
      chart.value = dashboard.document.widgets.sales.type;
      status.value = "Undone";
    } else {
      const dryRun = status.value !== "Preview only";
      const result = dashboard.execute(command, { dryRun, expectedRevision: dashboard.revision });
      if (!result.ok) throw new Error(result.errors[0].message);
      chart.value = result.document.widgets.sales.type;
      status.value = dryRun ? "Preview only" : "Applied";
    }
  } catch {
    error.value = "Could not run the example. Try again or reload the page.";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="terminal">
    <div class="request">“Show monthly sales as a line chart.”</div>
    <div class="code">
      <div class="eyebrow">Example command</div>
      <pre><code>{
  "type": <strong>"{{ command.type }}"</strong>,
  "payload": {
    "id": "{{ command.payload.id }}",
    "type": <strong>"{{ command.payload.type }}"</strong>
  }
}</code></pre>
    </div>
    <div class="result">
      <div aria-live="polite">
        <h3>Monthly sales</h3>
        <span>{{ status }} · {{ chart }}</span>
      </div>
      <svg viewBox="0 0 170 68" aria-hidden="true" :key="status">
        <defs>
          <linearGradient id="sales-fill" x2="0" y2="1">
            <stop stop-color="#ff916c" stop-opacity=".48" />
            <stop offset="1" stop-color="#ff916c" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path d="M1 65H169" stroke="#64716a" />
        <g v-if="status !== 'Applied'" :class="{ghost: status === 'Preview only'}" fill="#ff916c">
          <rect v-for="(v,i) in sales" :key="i" :x="6+i*28" :y="64-v/650" width="17" :height="v/650" rx="1" />
        </g>
        <g v-if="chart === 'line-chart'" fill="none" stroke="#ffba9e" stroke-width="2">
          <polyline v-if="status === 'Preview only'" :points="points" stroke-dasharray="5 4" />
          <g v-else>
            <polygon :points="`14,64 ${points} 154,64`" fill="url(#sales-fill)" stroke="none" />
            <polyline :points="points" stroke="#ff916c" stroke-width="3" />
          </g>
          <circle v-for="(v,i) in sales" :key="i" :cx="14+i*28" :cy="64-v/650" r="3"
            :fill="status === 'Applied' ? '#ffba9e' : '#202d29'" />
        </g>
      </svg>
    </div>
    <button class="action" type="button" :disabled="busy" @click="advance">
      {{ busy ? 'Loading…' : `${actions[status]} change` }}
      <span aria-hidden="true">{{ status === 'Applied' ? '↶' : '→' }}</span>
    </button>
    <div v-if="error" role="alert">{{ error }}</div>
  </div>
</template>

<style scoped>
.terminal { border-radius: .75rem; border: 1px solid #53615c; background:#202d29; overflow:hidden; }
.request,.code,.result { padding: 1.5rem clamp(1rem, 2.4vw, 2.5rem); }
.request { font-size:clamp(1rem,1.4vw,1.25rem); background:#2c3a36; }
.code { border-bottom: 1px solid #43514c; }
pre { margin-top:1rem; font-size:clamp(.75rem,1.1vw,.9375rem); line-height:1.55; overflow:auto; }
strong, .code .eyebrow { color:#ff9c7d; font-weight:500; }
.result { display:flex; align-items:center; justify-content:space-between; gap: .75rem; }
h3 { font-weight:550; }
.result span { color: #c4cdc8; font-size: .875rem; }
svg { width: min(42%, 11rem); }
.ghost { opacity: .25; }
button.action {
  color: var(--ink);
  background: var(--paper);
  min-height: 2.75rem;
  width: min(12.5rem, calc(100% - 2rem));
  cursor:pointer;
  margin: 0 clamp(1rem, 2.4vw, 2.5rem) 1.75rem;
}
button.action:hover { background:#ffb69e; }
button.action:focus-visible { outline-color: var(--paper); }
[role="alert"] { margin: 0 1rem 1rem; }
@media (prefers-reduced-motion:no-preference) {
  @keyframes draw { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0); } }
  @keyframes restore { from { transform:scaleY(0); } }
  svg > g[stroke] { animation:draw .55s ease-out; }
  g:not(.ghost) rect { transform-origin:bottom; transform-box:fill-box; animation:restore .5s var(--ease); }
  button { transition:background .3s; }
}
</style>
