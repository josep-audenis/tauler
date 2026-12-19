<script setup>
import { useData } from "vitepress";
import DefaultTheme from "vitepress/theme";
import { computed } from "vue";

const { Layout } = DefaultTheme;
const { page, theme } = useData();
const guides = theme.value.sidebar.flatMap(group => group.items);
const chapter = computed(() => guides.findIndex(item =>
  item.link === `/${page.value.relativePath.replace(/\.md$/, "")}`
) + 1);
</script>

<template>
  <Layout>
    <template #doc-before>
      <div v-if="chapter" class="guide-index" :key="chapter">
        Documentation <span>/</span> Guide {{ String(chapter).padStart(2, '0') }}
      </div>
    </template>
    <template #sidebar-nav-after>
      <a class="open-studio" href="/playground/" target="_self">Open Studio <span aria-hidden="true">↗</span></a>
    </template>
  </Layout>
</template>
