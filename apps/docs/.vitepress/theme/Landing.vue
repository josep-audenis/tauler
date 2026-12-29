<script setup>
import { VPIcon } from "vitepress/theme";
import { onMounted, onUnmounted, ref } from "vue";
import { demo, docs, repository as repo, sections } from "../../../../docs/brand/navigation.js";
import CommandFigure from "./CommandFigure.vue";
import DashboardStack from "./DashboardStack.vue";
import DataFigure from "./DataFigure.vue";
import FilmFigure from "./FilmFigure.vue";
import ReportFigure from "./ReportFigure.vue";
import WidgetExample from "./WidgetExample.vue";
import "../../../../docs/brand/mast.css";
import "./landing.css";

const main = ref(null);
let observer;
onMounted(() => {
  const sections = main.value.querySelectorAll(".chapter");
  if (!("IntersectionObserver" in window)) return;
  observer = new IntersectionObserver((entries) => {
    for (const {isIntersecting,target} of entries) {
      if (!isIntersecting) continue;
      target.classList.remove("pending");
      target.classList.add("in-view");
      observer.unobserve(target);
    }
  }, {rootMargin: "0px 0px -12%"});
  for (const section of sections) {
    section.classList.add("pending");
    observer.observe(section);
  }
});
onUnmounted(() => observer?.disconnect());
</script>

<template>
  <div class="landing">
    <a class="skip-main" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="mast">
        <a href="/" aria-label="Tauler home"><img src="/tauler.svg" width="128" height="27" alt="Tauler" /></a>
        <nav aria-label="Main">
          <a v-for="item in sections" :key="item.link" :href="item.link.slice(1)" :class="{extra: item.link !== '/#charts'}">{{ item.text }}</a>
          <a :href="docs">Docs</a>
          <a :href="demo" target="_self">Demo</a>
        </nav>
        <a class="destination" :href="repo" aria-label="GitHub">
          <VPIcon icon="simple-icons:github" aria-hidden="true" />
          <span>GitHub</span>
          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 13 13 3M4 3H13V12" />
          </svg>
        </a>
      </div>
    </header>
    <main id="main" ref="main">
      <section class="measure intro">
        <div class="pitch">
          <div class="eyebrow"><i /> Open source <span>/</span> MIT license</div>
          <h1>Dashboards<br /> as <em>documents.</em></h1>
          <p>Tauler is an open-source dashboard framework for humans and AI agents. Build visually, version your JSON file in Git, and embed it in React.</p>
          <div class="actions">
            <a class="action primary" :href="demo" target="_self">
              Try live demo
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 12H21M14 5L21 12L14 19" />
              </svg>
            </a>
            <a class="action secondary" :href="docs">
              <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 6Q8 3 2 4V19Q8 18 12 21Q16 18 22 19V4Q16 3 12 6V21" />
              </svg>
              Read the docs
            </a>
          </div>
        </div>
        <DashboardStack />
      </section>
      <FilmFigure />
      <section class="measure principles" aria-label="Framework features">
        <a href="#charts">
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <path d="M7 3H22L29 10V33H7ZM22 3V10H29" />
            <path class="accent" d="M15 15C11 15 16 21 11 21C16 21 11 27 15 27M21 15C25 15 20 21 25 21C20 21 25 27 21 27" />
          </svg>
          <h2>Portable by design</h2>
          <p>Charts, queries and layouts live in one JSON file. Review changes in a pull request or generate a dashboard from a script.</p>
        </a>
        <a href="#agents">
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <rect x="3" y="5" width="30" height="26" rx="3" />
            <path d="M3 12H33M8 8.5H9M13 8.5H14" />
            <path class="accent" d="M10 17L15 21.5L10 26M18 26H25" />
          </svg>
          <h2>One command API</h2>
          <p>Studio, the SDK, the CLI and AI agents use the same commands. Every edit is validated and can be undone.</p>
        </a>
        <a href="#data">
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <ellipse cx="18" cy="8" rx="13" ry="5" />
            <path d="M5 8V28A13 5 0 0 0 31 28V8" />
            <path class="accent" d="M5 18A13 5 0 0 0 31 18" />
          </svg>
          <h2>Native data sources</h2>
          <p>Keep your SQL and MongoDB pipelines. Connect files and REST APIs alongside them, with credentials on the server.</p>
        </a>
      </section>
      <section id="charts" class="measure chapter" aria-labelledby="chart-title">
        <div class="eyebrow"><i /> 01 <span>/</span> Visuals</div>
        <WidgetExample />
      </section>
      <section id="filters" class="measure chapter pair" aria-labelledby="filter-title">
        <div class="story">
          <div class="eyebrow"><i /> 02 <span>/</span> Cross-filtering</div>
          <h2 id="filter-title">One click, <em>two updates.</em></h2>
          <p>Pick a region in the sample report. The sales total and the trend line update together. Pick it again to see all regions.</p>
          <p>In Studio, set a chart’s click action to update a variable. Use it in a query or a filter. Only datasets that use that variable run again.</p>
          <a class="chapter-link" :href="demo" target="_self">Try it in Studio <span aria-hidden="true">→</span></a>
        </div>
        <ReportFigure />
      </section>
      <section id="data" class="measure chapter pair" aria-labelledby="data-title">
        <div class="story">
          <div class="eyebrow"><i /> 03 <span>/</span> Data adapters</div>
          <h2 id="data-title">Keep your <em>queries.</em></h2>
          <p>Start with a CSV or JSON file in your browser. For live data, use the gateway to run PostgreSQL queries, MongoDB pipelines or REST requests. Credentials stay on the server.</p>
          <p>Group rows by month, join another dataset or calculate a margin. Studio shows the result as you build each step.</p>
          <a class="chapter-link" href="/guide/data">Explore data transforms <span aria-hidden="true">→</span></a>
        </div>
        <DataFigure />
      </section>
      <section id="agents" class="chapter night" aria-labelledby="agent-title">
        <div class="measure pair">
          <div class="story">
            <div class="eyebrow"><i /> 04 <span>/</span> AI agents &amp; MCP</div>
            <h2 id="agent-title">Preview the edit.<br /><em>Then apply it.</em></h2>
            <p>Connect an AI agent through MCP. It can inspect your dashboard, discover widget types and propose the same commands you use in Studio.</p>
            <p>Give it access to your data and it reads the numbers each visual shows. Give it a browser too and it sees the page as a picture, so it can check its own work.</p>
            <p>Preview the command to see a dashed line over the original bars. Apply it to replace the bars with a line, then undo the edit in one step.</p>
            <a class="chapter-link" href="/guide/agents">Connect an agent <span aria-hidden="true">→</span></a>
          </div>
          <CommandFigure />
        </div>
      </section>
      <section class="start">
        <div class="measure">
          <div>
            <h2>Bring it into <em>React.</em></h2>
            <p>Render your JSON with <code>DashboardViewer</code>. Add <code>DashboardEditor</code> to let people arrange widgets, bind fields and change styles inside your app.</p>
          </div>
          <div class="actions">
            <a class="action primary" :href="`${docs}#render-it`">See the code <span aria-hidden="true">→</span></a>
            <a class="action secondary" :href="demo" target="_self">Open demo</a>
          </div>
        </div>
      </section>
    </main>
    <footer class="measure">
      <a href="/"><img src="/tauler.svg" width="104" height="22" alt="Tauler home" /></a>
      <a :href="docs">Docs</a>
      <a :href="demo" target="_self">Demo</a>
      <a :href="`${repo}/blob/main/ROADMAP.md`">Roadmap</a>
      <a :href="repo">GitHub</a>
    </footer>
  </div>
</template>
