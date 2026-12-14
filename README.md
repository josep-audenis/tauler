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

| Package                                                | What it does                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@tauler/core`](packages/core)                        | Document schema (Zod + JSON Schema), parsing/migration, reference and layout validation, 17 built-in commands (incl. `widget.changeType`), atomic transactions, undo/redo, revision checks, dry runs, widget metadata. No DOM, no React.                                                                       |
| [`@tauler/data`](packages/data)                        | `DataFrame` with type inference, adapter protocol, `memory`, `json` and `csv` adapters, declarative transforms (select, rename, filter, sort, limit, aggregate), data engine with timeouts, cancellation, row limits, connection reuse.                                                                        |
| [`@tauler/react`](packages/react)                      | `<DashboardViewer>`: CSS-grid layout, line/bar/scatter/pie charts (ECharts), KPI, table, text; Power BI-style formatting and report themes; per-widget loading/error states. `@tauler/react/editor`: `<DashboardEditor>` with drag/resize canvas, field wells and a format pane generated from widget schemas. |
| [`apps/studio`](apps/studio)                           | Tauler Studio: browser-only visual editor. Import CSV/JSON, build and format visuals, autosave, export.                                                                                                                                                                                                        |
| [`examples/basic-dashboard`](examples/basic-dashboard) | Local JSON file → adapter → document → viewer, with SDK-driven add/undo/redo/theme/import/export.                                                                                                                                                                                                              |

Package names are provisional; npm scope availability has not been verified.

## Quick start (from source)

Requires Node ≥ 20.19 and pnpm 10.

```sh
pnpm install
pnpm dev        # Tauler Studio at http://localhost:5173
pnpm example    # SDK + viewer example
pnpm check      # lint + typecheck + test + build
pnpm test:e2e   # Playwright (needs `npx playwright install chromium` once)
```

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
- [docs/adr](docs/adr): architecture decision records (0007: formatting model).
- [AGENTS.md](AGENTS.md): conventions for contributors and coding agents.
- [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE).
