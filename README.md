# Tauler

**The open-source dashboard framework for humans and AI agents.**

_Tauler_ is Catalan for "board". It is a headless dashboard engine plus the pieces around it:
a portable JSON dashboard document, a validated command API for changing it, a data-source
protocol that does not assume SQL, and React components that render it. The same commands serve a
visual editor, a script, a CLI or an AI agent.

> **Status: early development (v0.1, unreleased).** The headless core, the data layer with memory
> and JSON adapters, and a read-only React viewer work end to end. The visual editor (Tauler
> Studio), CLI, MCP server, gateway and database connectors are **planned, not built**. See
> [ROADMAP.md](ROADMAP.md).

## Why

Most dashboard tools are applications first: tied to SQL, hard to embed, hard to drive from code,
and with AI bolted on. Tauler starts from the document instead. A dashboard is a declarative,
versioned, Git-friendly JSON file; every change is a validated, undoable command; data comes
through adapters that declare their capabilities. Humans and agents get the same interface.

## What works today

| Package                                                                         | What it does                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`@tauler/core`](packages/core)                                                 | Document schema (Zod + JSON Schema), parsing/migration, reference and layout validation, 24 built-in commands (incl. `widget.changeType`, pages, variables), atomic transactions, undo/redo, revision checks, dry runs, widget metadata. No DOM, no React.                                                                                                                                             |
| [`@tauler/data`](packages/data)                                                 | `DataFrame` with type inference, adapter protocol, `memory`, `json`, `csv` and `rest` adapters, `createHttpProvider` (gateway client), adapter contract checks, declarative transforms (select, rename, filter, sort, limit, aggregate, calculate with a safe expression language, join across sources) with adapter push-down, data engine with timeouts, cancellation, row limits, connection reuse. |
| [`@tauler/react`](packages/react)                                               | `<DashboardViewer>`: CSS-grid layout, report pages, line/bar/scatter/pie charts (ECharts), KPI, gauge, table, text, slicers; variables with cross-filtering on click; Power BI-style formatting, colour scales and report themes; per-widget loading/error states. `@tauler/react/editor`: `<DashboardEditor>` with drag/resize canvas, field wells and a format pane generated from widget schemas.   |
| [`@tauler/postgres`](packages/postgres) / [`@tauler/mongodb`](packages/mongodb) | Database adapters: native SQL / aggregation pipelines, read-only, row limits pushed to the server, server-side cancellation, schema discovery.                                                                                                                                                                                                                                                         |
| [`@tauler/gateway`](packages/gateway)                                           | Server that runs datasets for browsers so credentials never leave it: HTTP API, `tauler-gateway` CLI, token auth with per-connection hooks, error redaction, CORS allowlist.                                                                                                                                                                                                                           |
| [`@tauler/cli`](packages/cli)                                                   | `tauler` command line (validate, inspect, apply commands, JSON Schemas, dataset previews; `--json`, stable exit codes) and an MCP server so AI agents can inspect and edit dashboards through validated, undoable commands and preview data through a gateway.                                                                                                                                         |
| [`apps/studio`](apps/studio)                                                    | Tauler Studio: browser-only visual editor. Import CSV/JSON, build and format visuals, autosave, export.                                                                                                                                                                                                                                                                                                |
| [`examples/gateway`](examples/gateway)                                          | A two-page report on PostgreSQL and MongoDB through the gateway, with a slicer that reaches SQL as a parameter, edited in the browser.                                                                                                                                                                                                                                                                 |
| [`examples/basic-dashboard`](examples/basic-dashboard)                          | Local JSON file → adapter → document → viewer, with SDK-driven add/undo/redo/theme/import/export.                                                                                                                                                                                                                                                                                                      |

Package names are provisional until the `@tauler` npm scope is reserved (unclaimed as of
2026-12-14).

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

For agents, register `tauler mcp <dashboard.json> --config <gateway.json>` as a stdio MCP server
(add `--read-only` to allow dry runs only). See [ADR-0010](docs/adr/0010-cli-and-mcp.md).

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
- [ROADMAP.md](ROADMAP.md): what is done, next, and deliberately deferred.
- [docs/adr](docs/adr): architecture decision records (0007: formatting model, 0008: gateway, 0009: report variables, 0010: CLI and MCP, 0011: analytics).
- [AGENTS.md](AGENTS.md): conventions for contributors and coding agents.
- [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE).
