import { defineConfig } from "vitepress";

const repo = "https://github.com/josep-audenis/tauler";

// Served by Cloudflare Pages (project "tauler", builds `main`) at https://tauler.josepaudenis.com; the playground
// (Tauler Studio) is built into /playground/ next to it by `pnpm build:site`.
export default defineConfig({
  title: "Tauler",
  description: "The open-source dashboard framework for humans and AI agents.",
  head: [["link", { rel: "icon", type: "image/svg+xml", href: "/logo.svg" }]],
  cleanUrls: true,
  lastUpdated: false,
  themeConfig: {
    logo: "/logo.svg",
    nav: [
      { text: "Guide", link: "/guide/getting-started" },
      { text: "Playground", link: "/playground/", target: "_self" },
      { text: "Roadmap", link: `${repo}/blob/main/ROADMAP.md` },
    ],
    sidebar: [
      {
        text: "Guide",
        items: [
          { text: "Getting started", link: "/guide/getting-started" },
          { text: "Dashboard documents", link: "/guide/documents" },
          { text: "Data, transforms and expressions", link: "/guide/data" },
          { text: "Gateway", link: "/guide/gateway" },
          { text: "CLI and MCP for agents", link: "/guide/agents" },
          { text: "Security", link: "/guide/security" },
          { text: "Performance", link: "/guide/performance" },
        ],
      },
    ],
    socialLinks: [{ icon: "github", link: repo }],
    editLink: { pattern: `${repo}/edit/main/apps/docs/:path` },
    footer: { message: "MIT licensed. Early development (v0.1, unreleased)." },
    search: { provider: "local" },
  },
});
