<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/tauler-lockup-reversed.svg">
    <img src="docs/brand/tauler-lockup.svg" alt="Tauler" height="64">
  </picture>
</h1>

<p align="center"><strong>The open-source dashboard framework for humans and AI agents.</strong></p>

<p align="center">
  <a href="https://github.com/josep-audenis/tauler/actions/workflows/ci.yml"><img src="https://github.com/josep-audenis/tauler/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/josep-audenis/tauler" alt="MIT license"></a>
  <a href="https://tauler.josepaudenis.com"><img src="https://img.shields.io/badge/docs-tauler.josepaudenis.com-blue" alt="Docs"></a>
  <a href="https://tauler.josepaudenis.com/playground/"><img src="https://img.shields.io/badge/try-playground-brightgreen" alt="Playground"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20.19-339933?logo=node.js&amp;logoColor=white" alt="Node.js 20.19 or later">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript">
</p>

<p align="center">
  <a href="https://tauler.josepaudenis.com">Overview</a> ·
  <a href="https://tauler.josepaudenis.com/guide/getting-started">Docs</a> ·
  <a href="https://tauler.josepaudenis.com/playground/?demo">Demo</a> ·
  <a href="https://tauler.josepaudenis.com/playground/">Playground</a> ·
  <a href="#quick-start-from-source">Quick start</a> ·
  <a href="ARCHITECTURE.md">Architecture</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="docs/adr">Decisions</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

_Tauler_ is Catalan for "board". It is a headless dashboard engine plus the pieces around it:
a portable JSON dashboard document, a validated command API for changing it, a data-source
protocol that does not assume SQL, and React components that render it. The same commands serve a
visual editor, a script, a CLI or an AI agent.

> [!NOTE]
> **Early development (v0.14).** The core, data layer, database adapters, gateway,
> React viewer and editor, Tauler Studio, CLI and MCP server work end to end (some as a first
> cut). The [docs site and playground](https://tauler.josepaudenis.com) are live; the gateway
> Docker image is built but not published yet. Packages are on npm under `@tauler/*`; APIs may
> still change between minor versions. See [ROADMAP.md](ROADMAP.md).

## Why

Most dashboard tools are applications first: tied to SQL, hard to embed, hard to drive from code,
and with AI bolted on. Tauler starts from the document instead.

- **A dashboard is a file.** Declarative, versioned, Git-friendly JSON with a JSON
  Schema. Review it in a pull request, generate it from a script.
- **Every change is a command.** Validated, atomic, undoable and checked against the revision it
  was made on. Failures are structured issues a program or an agent can act on.
- **Data stays where it lives.** Adapters declare what they can do and transforms push down to
  the source; the gateway keeps credentials on the server.
- **Humans and agents share one interface.** Studio, the SDK, the CLI and the MCP server all send
  the same commands.
- **It looks like your product.** Every colour, font, radius and gap in the viewer is a
  `--tauler-*` CSS custom property, and report themes (palette, fonts, colours) are document data.

## What works today

### Packages

- [`@tauler/core`](packages/core): document schema (Zod + JSON Schema), parsing and migration,
  reference and layout validation, 24 built-in commands (incl. `widget.changeType`, pages,
  variables), atomic transactions, undo/redo, revision checks, dry runs, widget metadata. No DOM,
  no React.
- [`@tauler/data`](packages/data): `DataFrame` with type inference; adapter protocol; `memory`,
  `json`, `csv` and `rest` adapters; `createHttpProvider` (gateway client); adapter contract
  checks; declarative transforms (select, rename, filter, sort, limit, aggregate, bin, calculate with a
  safe expression language, join across sources) with adapter push-down; a data engine with
  timeouts, cancellation, row limits and connection reuse.
- [`@tauler/react`](packages/react): `<DashboardViewer>` with CSS-grid layout, report pages,
  line/area/bar/histogram/box-plot/combo/scatter/pie/funnel/waterfall/radar/candlestick charts, treemaps, sunbursts, sankey diagrams, heatmaps, country maps and pin maps (ECharts), timelines, KPI, gauge, table, matrix (pivot), text and
  slicers (including date ranges); variables with cross-filtering on click and highlight of the
  selection; Power BI-style formatting, colour scales and report themes;
  per-widget loading and error states. `@tauler/react/editor`: `<DashboardEditor>` with a
  drag/resize canvas, field wells and a format pane generated from widget schemas.
- [`@tauler/postgres`](packages/postgres) and [`@tauler/mongodb`](packages/mongodb): database
  adapters with native SQL / aggregation pipelines, read-only, row limits pushed to the server,
  server-side cancellation, schema discovery.
- [`@tauler/gateway`](packages/gateway): a server that runs datasets for browsers so credentials
  never leave it. HTTP API, `tauler-gateway` CLI, token auth with per-connection hooks, error
  redaction, CORS allowlist.
- [`@tauler/cli`](packages/cli): the `tauler` command line (validate, inspect, apply commands,
  JSON Schemas, dataset previews; `--json`, stable exit codes; `tauler mcp`).
- [`@tauler/collab`](packages/collab): several people edit one dashboard at once, each with their own
  undo. Bring your own transport, login and storage.

### Apps and examples

- [`apps/studio`](apps/studio): Tauler Studio, a browser-only visual editor. Drop or import
  CSV/JSON, build and format visuals, autosave, export.
- [`examples/gateway`](examples/gateway): a two-page report on PostgreSQL and MongoDB through the
  gateway, with a slicer that reaches SQL as a parameter, edited in the browser.
- [`examples/collab`](examples/collab): a dashboard several people edit together over WebSockets.
- [`examples/basic-dashboard`](examples/basic-dashboard): local JSON file → adapter → document →
- [`@tauler/agent`](packages/agent) and [`@tauler/mcp`](packages/mcp): agent tools (platform-free,
  with permission policies and audit entries) and an MCP server over stdio or HTTP, so AI agents
  can inspect and edit dashboards through validated, undoable commands and preview data through a
  gateway. The MCP server has no third-party runtime dependencies.
- [`@tauler/picture`](packages/picture): shows an agent the dashboard as a picture, drawn by an
  installed Chrome, Edge or Chromium.
  viewer, with SDK-driven add/undo/redo/theme/import/export.

Install from npm, e.g. `npm install @tauler/core @tauler/data @tauler/react` for an app, or
`npm install -g @tauler/cli` for the command line.

## Quick start (from source)

Requires Node ≥ 20.19 and pnpm 10.

```sh
pnpm install
pnpm dev        # Tauler Studio at http://localhost:5173
pnpm example    # SDK + viewer example
pnpm check      # lint + typecheck + test + build
pnpm test:e2e   # Playwright (needs `npx playwright install chromium` once)
```

### From the command line, or an AI agent

```sh
pnpm build
alias tauler="node packages/cli/dist/cli.js"
tauler inspect examples/gateway/src/dashboard.json
echo '[{"type":"page.update","payload":{"id":"shop","title":"Shop"}}]' \
  | tauler apply examples/gateway/src/dashboard.json - --dry-run
tauler query examples/gateway/src/dashboard.json monthly \
  --config examples/gateway/gateway.json --var 'region=["West"]'   # needs the example's env vars
tauler schema commands                                             # every command as JSON Schema
```

For agents, register `tauler-mcp <dashboard.json> --create --data <folder>` (or `tauler mcp`) as a stdio MCP server
over a folder of CSV and JSON files, with `--config <gateway.json>` for databases and APIs,
or add `--http` to serve it over Streamable HTTP behind a bearer token. `--read-only`,
`--policy <policy.json>` (which tools and command types an agent gets) and
`--audit-log <file.jsonl>` control and record what it does. See
[ADR-0010](docs/adr/0010-cli-and-mcp.md), [ADR-0012](docs/adr/0012-agent-interfaces.md),
[ADR-0013](docs/adr/0013-agent-and-mcp-packages.md) and
[ADR-0014](docs/adr/0014-agent-parity.md).

### Live databases through the gateway

```sh
docker compose up -d                          # PostgreSQL + MongoDB with sample data
pnpm build
pnpm --filter gateway-example gateway         # gateway on http://127.0.0.1:4280
pnpm --filter gateway-example dev             # http://localhost:5174
```

In your own app, point any viewer or editor at a gateway:

```tsx
const provider = createHttpProvider({
  url: "https://data.example.com",
  headers: { authorization: `Bearer ${token}` },
});
<DashboardViewer document={doc} provider={provider} />;
```

and run `tauler-gateway --config tauler-gateway.json` with connections such as
`{ "warehouse": { "adapter": "postgres", "config": { "connectionString": { "$env": "PG_URL" } } } }`.

### Change a dashboard from code

```ts
import { createDashboard } from "@tauler/core";

const dashboard = createDashboard({ title: "Sales" });

const result = dashboard.transaction([
  { type: "source.add", payload: { id: "files", adapter: "json", connectionRef: "sales-json" } },
  { type: "dataset.add", payload: { id: "sales", source: "files", query: { path: "rows" } } },
  {
    type: "widget.add",
    payload: {
      type: "line-chart",
      title: "Revenue",
      dataset: "sales",
      encoding: { x: { field: "month" }, y: { field: "revenue" } },
    },
  },
]);

if (!result.ok) console.error(result.errors); // [{ code, message, path, details }]
dashboard.undo();
const json = JSON.stringify(dashboard.toJSON(), null, 2);
```

Every failure is a structured issue (`code`, JSON Pointer `path`, `details`) that a program or an
agent can act on, for example:

```json
{
  "code": "INVALID_FIELD_REFERENCE",
  "path": "/widgets/revenue/encoding/y/field",
  "message": "Field \"revnue\" does not exist.",
  "details": { "availableFields": ["month", "revenue"] }
}
```

### Render it

```tsx
import { openDashboard } from "@tauler/core";
import { createDataEngine, jsonAdapter } from "@tauler/data";
import { DashboardViewer, useDashboardDocument } from "@tauler/react";
import "@tauler/react/styles.css";

// The host maps connectionRefs to real config. Documents never hold URLs or credentials.
const provider = createDataEngine({
  adapters: [jsonAdapter],
  connections: (ref) => (ref === "sales-json" ? { url: "/sales.json" } : undefined),
});

const opened = openDashboard(storedJson); // validates untrusted input
if (!opened.ok) throw new Error(opened.errors[0]?.message);
const dashboard = opened.value;

function Page() {
  return <DashboardViewer document={useDashboardDocument(dashboard)} provider={provider} />;
}
```

`provider` is any object with `runDataset(document, datasetId, { signal })`, so a host app can
serve data from its own backend without using Tauler's adapters at all.

## Learn more

- [ARCHITECTURE.md](ARCHITECTURE.md): packages, document model, commands, data protocol, security.
- [tauler.josepaudenis.com](https://tauler.josepaudenis.com): the docs site and
  [playground](https://tauler.josepaudenis.com/playground/), built from [apps/docs](apps/docs)
  (`pnpm --filter @tauler/docs dev`) by `pnpm build:site`.
- [docker/gateway.Dockerfile](docker/gateway.Dockerfile): the gateway as a container image.
- [ROADMAP.md](ROADMAP.md): what is done, next, and deliberately deferred.
- [docs/adr](docs/adr): architecture decision records (0007: formatting model, 0008: gateway, 0009: report variables, 0010: CLI and MCP, 0011: analytics, 0012: agent interfaces, 0013: agent and MCP packages, 0015: pictures for agents, 0016: collaboration).
- [AGENTS.md](AGENTS.md): conventions for contributors and coding agents.
- [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [SECURITY.md](SECURITY.md).
- [docs/brand](docs/brand): the logo as SVG (lockup, mark, wordmark, app icon; light and dark).

## License

[MIT](LICENSE).
