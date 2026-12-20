import type { EnhanceAppContext } from "vitepress";
import DefaultTheme from "vitepress/theme";
import { defineAsyncComponent } from "vue";
import GuideLayout from "./GuideLayout.vue";
import "./brand.css";

export default {
  extends: DefaultTheme,
  Layout: GuideLayout,
  enhanceApp({ app }: EnhanceAppContext) {
    // In chunks of their own. VitePress strips static markup from the first script of a page, and
    // cuts too much when a component imported by the page has several pieces of it: the script then
    // does not parse, and nothing on the page works.
    app.component(
      "Landing",
      defineAsyncComponent(() => import("./Landing.vue")),
    );
    app.component(
      "QuickStart",
      defineAsyncComponent(() => import("./QuickStart.vue")),
    );
    app.component(
      "PlotFigure",
      defineAsyncComponent(() => import("./PlotFigure.vue")),
    );
  },
};
