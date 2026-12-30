import { defineConfig } from "vitepress";

import { demo, docs, repository as repo, sections } from "../../../docs/brand/navigation.js";

// Served by Cloudflare Pages (project "tauler", builds `main`) at https://tauler.josepaudenis.com; the playground
// (Tauler Studio) is built into /playground/ next to it by `pnpm build:site`.
export default defineConfig({
  title: "Tauler",
  description: "The open-source dashboard framework for humans and AI agents.",
  head: [["link", { rel: "icon", type: "image/svg+xml", href: "/logo.svg" }]],
  cleanUrls: true,
  vite: {
    resolve: { conditions: ["@tauler/source", "module", "browser", "development|production"] },
    server: { proxy: { "/playground/": "http://127.0.0.1:5177" } },
  },
  lastUpdated: false,
  themeConfig: {
    logo: {
      light: { src: "/tauler.svg", alt: "Tauler" },
      dark: { src: "/tauler-dark.svg", alt: "Tauler" },
    },
    siteTitle: false,
    nav: [
      ...sections,
      { text: "Docs", link: docs, activeMatch: "^/guide/" },
      { text: "Demo", link: demo, target: "_self" },
    ],
    sidebar: [
      {
        text: "Essentials",
        items: [
          { text: "Getting started", link: docs },
          { text: "Dashboard documents", link: "/guide/documents" },
          { text: "Data and transforms", link: "/guide/data" },
        ],
      },
      {
        text: "Integrations",
        items: [
          { text: "Gateway", link: "/guide/gateway" },
          { text: "Write an adapter", link: "/guide/adapters" },
          { text: "Edit together", link: "/guide/collaboration" },
          { text: "CLI and MCP for agents", link: "/guide/agents" },
        ],
      },
      {
        text: "Deployment",
        items: [
          { text: "Security", link: "/guide/security" },
          { text: "Performance", link: "/guide/performance" },
        ],
      },
    ],
    socialLinks: [{ icon: "github", link: repo }],
    editLink: { pattern: `${repo}/edit/main/apps/docs/:path` },
    footer: { message: "Tauler is open source under the MIT license." },
    search: { provider: "local" },
  },
});
