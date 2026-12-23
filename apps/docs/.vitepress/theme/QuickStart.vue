<script setup>
import { demo } from "../../../../docs/brand/navigation.js";
</script>

<template>
  <div class="quick-start">
    <a :href="demo" target="_self">
      <svg viewBox="0 0 220 92" aria-hidden="true">
        <path class="guide" d="M25 14H195M25 78H195M52 4V88M168 4V88"/>
        <g class="sheet">
          <rect x="52" y="14" width="116" height="64" rx="5"/>
          <path d="M52 27H168M59 21H61M65 21H67M71 21H73M101 27V78"/>
          <path class="ink" d="M64 65V52H70V65ZM74 65V46H80V65ZM84 65V38H90V65Z"/>
          <path d="M111 64H157M111 38H131"/>
          <path class="trace" d="M111 57L121 49L132 53L146 40L157 44"/>
        </g>
        <path class="cursor" d="M150 58L172 67L163 70L160 80Z"/>
      </svg>
      <strong>Interactive demo <span aria-hidden="true">→</span></strong>
      Filter sales by region and edit a working dashboard.
    </a>
    <a href="/playground/" target="_self">
      <svg viewBox="0 0 220 92" aria-hidden="true">
        <path class="guide" d="M25 14H195M25 78H195M52 4V88M168 4V88"/>
        <g class="sheet">
          <rect x="52" y="14" width="116" height="64" rx="5"/>
          <path d="M52 27H168M59 21H61M65 21H67M71 21H73M132 27V78M142 39H158M142 47H155M142 55H158M142 63H151"/>
          <path class="guide" d="M64 37H120V68H64Z"/>
        </g>
        <g class="cursor">
          <rect x="81" y="28" width="44" height="31" rx="3"/>
          <path d="M89 36H117M89 43H117M89 50H117M98 36V50"/>
        </g>
      </svg>
      <strong>Studio playground <span aria-hidden="true">→</span></strong>
      Drop in a CSV or JSON file and build your own report.
    </a>
  </div>
</template>

<style scoped>
.quick-start { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%, 14rem),1fr)); gap:1rem; margin-block:1.5rem; }
.quick-start a {
  border:1px solid var(--vp-c-divider); border-radius:10px; padding:0 1.2rem 1.15rem;
  color:var(--vp-c-text-2); font-weight:400; font-size:.9375rem; line-height:1.5;
  text-decoration:none; background:var(--sheet); overflow:hidden;
}
.quick-start strong { display:flex; justify-content:space-between; font-weight:570; color:var(--vp-c-text-1); margin:1rem 0 .25rem; font-size:1.075rem; letter-spacing:-.03em; }
.quick-start span { color:var(--vp-c-brand-1); }
.quick-start a:hover { border-color:var(--vp-c-brand-1); }
svg {
  width:calc(100% + 2.4rem); height:7.25rem; margin:0 -1.2rem;
  stroke:var(--vp-c-text-1); stroke-width:1.5; stroke-linejoin:round; stroke-linecap:round;
  background: radial-gradient(var(--vp-c-divider) .7px, transparent .9px) center / 12px 12px var(--vp-c-bg);
  border-bottom:1px solid var(--vp-c-divider);
}
.guide { stroke:var(--vp-c-text-2); opacity:.35; stroke-dasharray:3 4; fill:none; stroke-width:.9; }
.sheet { fill:var(--sheet); }
.trace { fill:none; stroke:var(--vp-c-brand-1); stroke-width:2.5; }
.ink { fill:var(--vp-c-text-1); }
.cursor { fill:var(--vp-c-brand-1); stroke:var(--vp-c-brand-1); }
.cursor path { stroke:var(--sheet); }
@media (prefers-reduced-motion:no-preference) {
  @keyframes settle { from { opacity:0; transform:translateY(12px); } }
  .sheet { animation:settle .65s cubic-bezier(.23,1,.32,1); }
  .cursor, span { transition:transform .45s cubic-bezier(.23,1,.32,1); }
  a:is(:hover,:focus-visible) .cursor { transform:translate(-11px,-8px); }
  a:last-child:is(:hover,:focus-visible) .cursor { transform:translate(-11px,9px); }
  a:is(:hover,:focus-visible) span { transform:translateX(4px); }
}
</style>
