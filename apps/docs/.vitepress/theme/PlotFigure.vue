<script setup>
import AnalysisPlot from "./AnalysisPlot.vue";

defineProps({ name: String });
</script>

<template>
  <figure><AnalysisPlot :name="name" /></figure>
</template>

<style scoped>
/* Always on light paper: the drawings have the colours of the light theme. */
figure {
  --ink: #17211f;
  --rust: #bb4025;
  --muted: #545b57;
  --line: #d7d8d1;
  width: min(100%, 28rem);
  box-sizing: border-box;
  margin: 1.25rem 0;
  padding: 1.25rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: .75rem;
  background: #fffefa;
}
svg { display: block; width: 100%; }
</style>
