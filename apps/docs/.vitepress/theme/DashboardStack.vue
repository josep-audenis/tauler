<script setup>
import { ref } from "vue";

const replay = ref(0);
// In the projected dashboard, vertical height is a translation in screen space.
const heights = [22, 38, 29, 55, 42, 72, 88];
const series =
  "30,221 49,212 64,215 88,199 106,207 132,189 143,194 159,182 176,192 201,178 220,184 244,165 259,173 279,155";
</script>

<template>
  <div class="stack">
    <svg :key="replay" aria-hidden="true" viewBox="0 0 640 548" fill="none" stroke="#1b2724" stroke-linejoin="round" stroke-linecap="round">
      <defs>
        <pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
          <path d="M0 0V4" stroke-width="1.6" />
        </pattern>
        <pattern id="rows" width="45" height="20" patternUnits="userSpaceOnUse" x="18" y="16">
          <rect width="45" height="20" stroke="#87908a" />
          <path d="M8 10H25" stroke-width="3" stroke="#68706d" />
        </pattern>
        <filter id="plate-shadow" x="-30%" y="-40%" width="160%" height="190%">
          <feGaussianBlur stdDeviation="13" />
        </filter>
        <g id="plane" transform="matrix(.98 .46 -.88 .48 283 35)">
          <rect width="306" height="256" rx="12" stroke-width="1.7" />
        </g>
        <g id="depth">
          <path d="M64 152 571 170Q581 170 577 179V189Q577 192 570 196L369 305Q358 311 346 305L70 176Q64 173 64 169Z" fill="#faf8ef" stroke-width="1.5" />
          <path d="M358 295 577 176V189Q577 192 570 196L369 305Q363 308 358 308Z" fill="url(#hatch)" stroke="none" />
        </g>
        <g id="bar">
          <path d="M0 0 14 6.57 24.56 .81 10.56 -5.76Z" fill="#ff9567" />
        </g>
        <g id="ring" transform="matrix(.98 .46 -.88 .48 455 184)" stroke-linecap="butt">
          <circle r="36" stroke="#24332f" stroke-width="24" />
          <circle r="36" stroke="#e4512a" stroke-width="24" stroke-dasharray="96 140" />
          <circle r="36" stroke="#ffaf80" stroke-width="24" stroke-dasharray="46 190" stroke-dashoffset="-96" />
          <circle r="36" stroke="#fffaf0" stroke-width="24" stroke-dasharray="27 210" stroke-dashoffset="-142" />
          <circle r="48" stroke-width="1.6" />
          <circle r="24" stroke-width="1.6" />
        </g>
        <path id="cross" d="M-5 0H5M0 -5V5" />
        <path id="node" d="M-3 -3H3V3H-3Z" fill="#faf9f5" />
      </defs>

      <!-- Registration marks and construction lines -->
      <g stroke="#88908a" stroke-width="1" opacity=".8">
        <path d="M24 142 349 294 618 147M30 365 359 519 616 379M21 179 343 3M217 4 618 193M20 402 329 233 616 405" stroke-dasharray="4 5" />
        <path d="M65 107V413M577 116V434M358 279V539M284 13V256" stroke-dasharray="3 5" />
        <use href="#cross" x="65" y="72" />
        <use href="#cross" x="577" y="72" />
        <use href="#cross" x="65" y="469" />
        <use href="#cross" x="577" y="469" />
      </g>
      <g class="data-layer">
        <use href="#plane" transform="translate(6 244)" fill="#17211f" opacity=".19" filter="url(#plate-shadow)" />
        <g transform="translate(0 209)">
          <use href="#depth" />
          <use href="#plane" fill="#f3f1ea" />
          <g transform="matrix(.98 .46 -.88 .48 283 35)">
            <rect x="18" y="16" width="270" height="220" rx="3" fill="url(#rows)" />
            <g class="cell">
              <rect x="108" y="176" width="45" height="20" fill="#ffd7be" stroke="#c84b27" stroke-width="2" />
              <path d="M116 186H138" stroke="#bc4221" stroke-width="3" />
            </g>
          </g>
          <use href="#plane" transform="translate(0 -57)" fill="#17211f" opacity=".2" filter="url(#plate-shadow)" />
        </g>
      </g>
      <g class="document-layer">
        <g transform="translate(0 106)">
          <use href="#depth" />
          <use href="#plane" fill="#ee6135" />
          <g transform="matrix(.98 .46 -.88 .48 283 35)" stroke="#fff1d9">
            <path stroke-width="4" d="M41 166Q32 166 32 175V191Q32 198 25 198Q32 198 32 206V222Q32 230 41 230M265 166Q274 166 274 175V191Q274 198 281 198Q274 198 274 206V222Q274 230 265 230" />
            <g class="code-strokes" stroke-width="5">
              <path pathLength="100" d="M58 166H83M101 166H174M70 181H102M117 181H162M180 181H230M70 196H128M143 196H167M70 211H90M105 211H166M182 211H213M58 226H80M99 226H152" />
              <path pathLength="100" d="M119 181H162M106 211H166M99 226H152" stroke="#812e19" />
            </g>
            <path d="M24 150H283" stroke="#ab3518" />
            <path v-for="i in 6" :key="i" :d="`M${18 + i * 36} 34v101`" stroke-dasharray="3 4" />
          </g>
          <use href="#plane" transform="translate(0 -57)" fill="#6a250e" opacity=".28" filter="url(#plate-shadow)" />
        </g>
      </g>

      <g class="view-layer">
        <use href="#depth" />
        <use href="#plane" fill="#fffdf8" />
        <g transform="matrix(.98 .46 -.88 .48 283 35)">
          <g fill="#faf9f4" stroke-width="1.4">
            <rect x="14" y="14" width="154" height="111" rx="6" />
            <rect x="178" y="14" width="114" height="111" rx="6" />
            <rect x="14" y="135" width="278" height="107" rx="6" />
          </g>
          <g stroke="#c2c3bd">
            <path d="M26 109H155M26 89H155M26 69H155M26 49H155M26 29H155" />
            <path d="M29 226H279M29 206H279M29 186H279M29 166H279" stroke-dasharray="3 4" />
            <path v-for="i in 10" :key="i" :d="`M${29 + i * 25} 148V226`" />
          </g>
          <path d="M29 153H72" stroke-width="5" />
          <path d="M81 153H96" stroke="#b3b6b0" stroke-width="5" />
          <polygon class="wash" :points="`${series} 279,226 30,226`" fill="#ff9963" opacity=".24" stroke="none" />
          <polyline :points="series" pathLength="100" stroke="#db4922" stroke-width="3.5" />
          <g class="wash" fill="#fffaf0" stroke="#cb431f" stroke-width="2.4">
            <circle cx="88" cy="199" r="3.5" />
            <circle cx="159" cy="182" r="3.5" />
            <circle cx="244" cy="165" r="3.5" />
            <circle cx="279" cy="155" r="3.5" />
          </g>
          <path d="M29 176V226H279" stroke-width="1.5" />
        </g>
        <g v-for="(h, i) in heights" :key="i" :transform="`translate(${216 + i*18}, ${99 + i*8.45})`" :style="{ '--delay': `${440+i*70}ms`, '--height': `${h}px` }" stroke-width="1.3">
          <g transform="skewY(25.14)"><rect class="face" :y="-h" width="14" :height="h" fill="#f26839" /></g>
          <g transform="translate(14 6.57) skewY(-28.61)"><rect class="face" :y="-h" width="10.56" :height="h" fill="#ab341e" /></g>
          <use class="cap" href="#bar" :y="-h" />
        </g>
        <g class="donut" transform="translate(-3 -2)">
          <use href="#ring" />
          <use v-for="i in 13" :key="i" href="#ring" :y="-i" />
        </g>
      </g>
      <g stroke="#b93d25" stroke-width="1.5">
        <use href="#node" x="65" y="411" />
        <use href="#node" x="577" y="433" />
        <use href="#node" x="358" y="537" />
        <use href="#node" x="284" y="13" />
      </g>
    </svg>
    <button type="button" class="replay" aria-label="Replay dashboard animation" title="Replay animation" @click="replay++">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.replay { display:none; }
@media (prefers-reduced-motion:no-preference) {
  .replay {
    display:grid;
    place-items:center;
    position:absolute;
    right:7%;
    bottom:0;
    border-radius:50%;
    height:2.5rem;
    width:2.5rem;
    padding:.65rem;
    cursor:pointer;
    color:var(--muted);
    transition:background .3s, color .3s, transform .6s var(--ease);
  }
  .replay:hover { color:var(--rust); background:#f3eae3; transform:rotate(-60deg); }
  @keyframes read-cell { from { transform:translateX(-90px); } }
  @keyframes ink { from { stroke-dashoffset:100; } }
  @keyframes reveal { from { opacity:0; } }
  @keyframes extrude { from { transform:scaleY(0); } }
  @keyframes raise-cap { from { transform:translateY(var(--height)); } }
  @keyframes turn { from { rotate:-90deg; scale:.3; } }
  .cell { animation:read-cell .8s var(--ease); }
  .code-strokes path, polyline {
    stroke-dasharray:100;
    animation:ink .85s .25s ease-out backwards;
  }
  polyline { animation-delay:.65s; }
  .wash { animation: reveal .6s .95s backwards; }
  .face { animation:extrude .72s var(--delay) var(--ease) backwards; }
  .cap { animation:raise-cap .72s var(--delay) var(--ease) backwards; }
  .donut { transform-origin: center; transform-box:fill-box; animation:turn .8s .48s var(--ease) backwards; }
}
</style>
