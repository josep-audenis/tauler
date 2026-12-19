<script setup>
import { computed, ref } from "vue";

const source = ref("csv");
const sources = {
  csv: {
    name: "CSV file",
    stages: ["sales.csv", "Group by month", "Monthly sales"],
    detail: "Studio reads the file locally and infers the field types from the rows.",
    code: "month,region,revenue\nJan,North,6000\nJan,South,5000\nJan,West,3000",
  },
  postgres: {
    name: "PostgreSQL",
    stages: ["warehouse", "Read-only SQL", "Regional sales"],
    detail: "Keep your SQL. The gateway runs it in a read-only transaction.",
    code: "SELECT region, SUM(revenue) AS total\nFROM sales\nWHERE year = 2026\nGROUP BY region",
  },
  mongodb: {
    name: "MongoDB",
    stages: ["analytics", "Group orders", "Order share"],
    detail: "Run an aggregation pipeline to count orders by region and compare each region’s share.",
    code: "[{ $match: { year: 2026 } },\n { $group: { _id: \"$region\", orders: { $sum: \"$orders\" } } },\n { $project: { region: \"$_id\", orders: 1 } }]",
  },
};
const current = computed(() => sources[source.value]);
</script>

<template>
  <div class="data-figure">
    <fieldset class="source-picker" aria-label="Data source example">
      <button v-for="(item,id) in sources" :key="id" type="button" :aria-pressed="source === id" @click="source = id">
        {{ item.name }}
      </button>
    </fieldset>

    <div class="diagram">
      <svg :key="source" aria-hidden="true" viewBox="0 14 640 266" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <title>{{ current.name }} data source, transform and chart pipeline</title>
        <g class="guide-lines" stroke-dasharray="3 5"><path d="M23 58H617M23 260H617M102 23V260M320 23V260M538 23V260" /></g>

        <g v-if="source === 'csv'" class="scene csv-scene">
          <g class="source-node">
            <path d="M47 58h91l26 26v125H47z" fill="var(--paper)" stroke="var(--ink)" stroke-width="2" />
            <path d="M138 58v27h26" stroke="var(--ink)" stroke-width="2" />
            <path d="M63 110h84M63 129h84M63 148h84M63 167h84" stroke="var(--line)" stroke-width="1.4" />
            <path d="M92 99v78M122 99v78" stroke="var(--line)" stroke-width="1.4" />
            <path d="M64 110h83M92 129h30M123 148h24M64 167h27" stroke="var(--rust)" stroke-width="3" />
          </g>
          <g class="flow-line" stroke="var(--ink)" stroke-width="1.8"><path d="M181 138h64" /><path d="M236 133l9 5-9 5" /></g>
          <g class="travel" fill="var(--rust)"><circle cx="184" cy="138" r="5" /></g>
          <g class="transform-node">
            <rect x="248" y="89" width="145" height="101" rx="10" fill="var(--paper)" stroke="var(--ink)" stroke-width="2" />
            <path d="M269 114h46M269 132h98M269 150h67" stroke="var(--muted)" stroke-width="2" />
            <path d="M269 132h52M269 150h34" stroke="var(--rust)" stroke-width="3" />
            <path d="M270 173h97" stroke="var(--line)" stroke-width="2" />
          </g>
          <g class="flow-line" stroke="var(--ink)" stroke-width="1.8"><path d="M396 138h68" /><path d="M455 133l9 5-9 5" /></g>
          <g class="travel" fill="var(--rust)"><circle cx="400" cy="138" r="5" /></g>
          <g class="result-node">
            <rect x="467" y="73" width="133" height="142" rx="10" fill="var(--paper)" stroke="var(--ink)" stroke-width="2" />
            <path d="M484 187V156l18-17 19 10 19-37 20 20 20-34" stroke="var(--rust)" stroke-width="3" />
            <g fill="var(--paper)" stroke="var(--rust)" stroke-width="2"><circle cx="502" cy="139" r="3" /><circle cx="521" cy="149" r="3" /><circle cx="540" cy="112" r="3" /><circle cx="560" cy="132" r="3" /></g>
          </g>
        </g>

        <g v-else-if="source === 'postgres'" class="scene postgres-scene">
          <g class="source-node">
            <ellipse cx="103" cy="82" rx="69" ry="23" fill="var(--paper)" stroke="var(--ink)" stroke-width="2" />
            <path d="M34 82v91c0 31 138 31 138 0V82" fill="var(--paper)" stroke="var(--ink)" stroke-width="2" />
            <path d="M34 126c0 30 138 30 138 0M34 167c0 30 138 30 138 0" stroke="var(--ink)" stroke-width="1.5" />
            <path d="M54 83c11 8 30 12 49 12s38-4 49-12" stroke="var(--rust)" stroke-width="3" />
          </g>
          <g class="flow-line" stroke="var(--ink)" stroke-width="1.8"><path d="M174 138h69" /><path d="M234 133l9 5-9 5" /></g>
          <g class="travel" fill="var(--rust)"><circle cx="177" cy="138" r="5" /></g>
          <g class="transform-node">
            <rect x="247" y="75" width="152" height="129" rx="10" fill="var(--ink)" stroke="var(--ink)" stroke-width="2" />
            <path d="M268 103h40M317 103h57M268 127h91M268 151h33M309 151h65M268 175h82" stroke="var(--paper)" stroke-width="2" />
            <path d="M268 103h40M268 151h33" stroke="#ff9c7d" stroke-width="3" />
          </g>
          <g class="flow-line" stroke="var(--ink)" stroke-width="1.8"><path d="M402 138h62" /><path d="M455 133l9 5-9 5" /></g>
          <g class="travel" fill="var(--rust)"><circle cx="405" cy="138" r="5" /></g>
          <g class="result-node">
            <rect x="470" y="76" width="130" height="128" rx="10" fill="var(--paper)" stroke="var(--ink)" stroke-width="2" />
            <path d="M493 179v-38h25v38M532 179v-66h25v66M571 179v-92h18v92" fill="#f7a078" stroke="var(--rust)" stroke-width="2" />
            <path d="M486 179h104" stroke="var(--ink)" stroke-width="2" />
          </g>
        </g>

        <g v-else class="scene mongo-scene">
          <g class="source-node">
            <path d="M55 74h96l23 30-23 30H55l-23-30z" fill="var(--paper)" stroke="var(--ink)" stroke-width="2" />
            <path d="M55 143h96l23 30-23 30H55l-23-30z" fill="var(--paper)" stroke="var(--ink)" stroke-width="2" />
            <path d="M58 101h43M58 115h75M58 170h30M97 170h43M58 184h66" stroke="var(--rust)" stroke-width="2.5" />
          </g>
          <g class="flow-line" stroke="var(--ink)" stroke-width="1.8"><path d="M177 138h65" /><path d="M233 133l9 5-9 5" /></g>
          <g class="travel" fill="var(--rust)"><circle cx="180" cy="138" r="5" /></g>
          <g class="transform-node">
            <path d="M268 77h113l19 19v90l-19 19H268l-19-19V96z" fill="var(--paper)" stroke="var(--ink)" stroke-width="2" />
            <path d="M266 105h23v70h-23M350 105h23v70h-23" stroke="var(--rust)" stroke-width="3" />
            <path d="M299 115h43M299 136h45M299 157h36" stroke="var(--muted)" stroke-width="2" />
          </g>
          <g class="flow-line" stroke="var(--ink)" stroke-width="1.8"><path d="M403 138h61" /><path d="M455 133l9 5-9 5" /></g>
          <g class="travel" fill="var(--rust)"><circle cx="406" cy="138" r="5" /></g>
          <g class="result-node">
            <circle cx="535" cy="140" r="59" fill="var(--paper)" stroke="var(--ink)" stroke-width="2" />
            <circle cx="535" cy="140" r="35" fill="none" stroke="#27564e" stroke-linecap="butt" stroke-width="18" stroke-dasharray="86 220" transform="rotate(-90 535 140)" />
            <circle cx="535" cy="140" r="35" fill="none" stroke="var(--rust)" stroke-linecap="butt" stroke-width="18" stroke-dasharray="62 220" stroke-dashoffset="-91" transform="rotate(-90 535 140)" />
            <circle cx="535" cy="140" r="35" fill="none" stroke="#efaa64" stroke-linecap="butt" stroke-width="18" stroke-dasharray="56 220" stroke-dashoffset="-158" transform="rotate(-90 535 140)" />
          </g>
        </g>
        <g class="registration" stroke="var(--rust)" stroke-width="1.4"><path d="M18 51H28V61H18ZM612 51H622V61H612ZM18 257H28V267H18ZM612 257H622V267H612Z" /></g>
      </svg>
      <div class="stages">
        <span v-for="stage in current.stages" :key="stage">{{ stage }}</span>
      </div>
    </div>

    <div class="native-query" aria-live="polite">
      <div class="source-caption"><span class="eyebrow">{{ current.name }}</span><span>{{ current.detail }}</span></div>
      <pre><code>{{ current.code }}</code></pre>
    </div>
  </div>
</template>

<style scoped>
.data-figure { position: relative; width: min(100%, 40rem); min-height: 24.25rem; margin-inline: auto; }
.source-picker { display:flex; flex-wrap:wrap; justify-content:center; gap: .4rem; }
button { border: 1px solid var(--line); border-radius: 0.4rem; padding: 0.6rem .9rem; color: var(--muted); background: var(--paper); font-size:.875rem; font-weight:500; cursor: pointer; }
button:hover { border-color: var(--ink); color: var(--ink); }
button[aria-pressed="true"] { border-color: var(--ink); color: var(--paper); background: var(--ink); }
button:focus-visible { outline: 2px solid var(--rust); outline-offset: 2px; }
.diagram { margin: .5rem 0 1rem; }
.travel circle { opacity: 0; }
svg { display: block; width: 100%; overflow: visible; }
.guide-lines { stroke: var(--line); stroke-width: 1; }
.stages { display:grid; grid-template-columns:repeat(3,1fr); font:500 clamp(.7rem,1vw,.875rem)/1.4 var(--vp-font-family-mono); color:var(--muted); text-align:center; text-wrap:balance; }
.native-query { position: relative; z-index: 1; display: grid; grid-template-columns: 1fr 1.25fr; gap: 1rem; align-items: start; border-top: 1px solid var(--line); padding-top: 1rem; }
.source-caption { display: grid; gap: 0.45rem; color: var(--muted); font-size: .9375rem; line-height: 1.5; }
.eyebrow { color: var(--rust); font: 600 0.68rem/1.2 var(--vp-font-family-mono); letter-spacing: 0.08em; text-transform: uppercase; }
pre { min-width:0; min-height: 9.5em; overflow-wrap:anywhere; padding: .875rem; border-radius: .45rem; background:#efefe9; color:var(--ink); font: .85rem/1.5 var(--vp-font-family-mono); white-space:pre-wrap; }
@media (prefers-reduced-motion: no-preference) {
  .in-view .source-node, .in-view .transform-node, .in-view .result-node { animation: arrive 540ms both cubic-bezier(.2,.75,.2,1); }
  .in-view .transform-node { animation-delay: 110ms; }
  .in-view .result-node { animation-delay: 220ms; }
  .in-view .flow-line { stroke-dasharray: 4 6; animation: draw-flow 420ms both linear 280ms; }
  .in-view .travel circle { animation: travel .65s ease-in-out 350ms; }
  .in-view .transform-node + .flow-line + .travel circle { animation-delay: 800ms; }
  .data-figure .source-node, .data-figure .transform-node, .data-figure .result-node { transition: transform 260ms cubic-bezier(.2,.75,.2,1); }
  .data-figure:hover .source-node { transform: translateY(-3px); }
  .data-figure:hover .result-node { transform: translateY(-5px); }
  @keyframes arrive { from { opacity: 0; transform: translateY(13px); } }
  @keyframes draw-flow { from { stroke-dashoffset: 56; opacity: 0; } }
  @keyframes travel { 10%,90% { opacity: 1; } to { transform:translateX(72px); opacity:0; } }
}
@media (max-width: 34rem) {
  .data-figure { min-height: 18rem; }
  .diagram { margin-inline: -0.45rem; }
  .stages { min-height:2.8em; padding-inline:.25rem; }
  button { padding: .65rem .5rem; font-size:.78rem; }
  .native-query { grid-template-columns: 1fr; gap: .7rem; }
}
</style>
