<script setup>
import { onMounted, onUnmounted, ref } from "vue";

const film = ref(null);
let observer;
// Once someone uses the player, scrolling no longer starts or pauses it.
const handOver = () => observer?.disconnect();

onMounted(() => {
  if (!("IntersectionObserver" in window)) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  observer = new IntersectionObserver((entries) => {
    // A browser can refuse to start a film (data saver, low power mode): the poster stays.
    if (entries.at(-1).intersectionRatio >= 0.5) film.value.play().catch(() => {});
    else film.value.pause();
  }, {threshold: 0.5});
  observer.observe(film.value);
});
onUnmounted(handOver);
</script>

<template>
  <section id="film" class="measure chapter pair" aria-labelledby="film-title">
    <div class="story">
      <div class="eyebrow"><i /> The film <span>/</span> 46 seconds</div>
      <h2 id="film-title">From raw data <em>to a dashboard.</em></h2>
      <p>Drop in a file, pick from 25 visuals, or ask your agent to build the page and turn it dark. Press one bar and every chart answers.</p>
      <p>The sales figures are sample data. The chat window is drawn for the film: you connect your own agent through MCP.</p>
      <a class="chapter-link" href="/playground/" target="_self">Try it with your own data <span aria-hidden="true">→</span></a>
    </div>
    <video ref="film" src="/film/tauler.mp4" poster="/film/poster.webp" width="1080" height="1350" controls muted playsinline
      preload="none" aria-label="Film about Tauler, 46 seconds, with sound but no speech" @pointerdown="handOver" @keydown="handOver" />
  </section>
</template>

<style scoped>
#film { border-bottom: 0; }
video {
  width: 100%;
  max-width: min(32rem, 64svh);
  height: auto;
  aspect-ratio: 4 / 5;
  justify-self: center;
  border-radius: 1.25rem;
  background: var(--ink);
  box-shadow: 0 1.5rem 3.5rem -1rem rgb(23 33 31 / 32%), 0 .25rem .75rem rgb(23 33 31 / 12%);
}
</style>
