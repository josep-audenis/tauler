# Tauler architecture

Tauler is **framework-first**: an engine and a document format, with applications as consumers.
Anything the future Studio, CLI or MCP server does goes through the same public APIs an external
developer gets. This file describes what exists; planned parts are marked _(planned)_.

## Packages and dependencies

```
   apps/studio, examples/*                  @tauler/gateway ── fastify
            │                                 ┆ (optional)  ┆
     @tauler/react ── echarts   @tauler/postgres ── pg    @tauler/mongodb ── mongodb
        │      │                         │                      │
        │   @tauler/data (adapters, engine, HTTP client) ◀──────┘
        │      │
        └── @tauler/core ── zod      @tauler/cli ── @tauler/mcp ── @tauler/agent
                                                       ┆ (optional) gateway, @tauler/picture
```

| Package                               | Depends on                                                                             | Must not depend on                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `@tauler/core`                        | `zod`                                                                                  | DOM, React, data access, chart libraries, Node APIs |
| `@tauler/data`                        | `@tauler/core` (peer), `zod`                                                           | DOM, React                                          |
| `@tauler/react`                       | core + data (peers), `react`, `echarts`                                                | editor code (the viewer must stay light)            |
| `@tauler/postgres`, `@tauler/mongodb` | core + data (peers), the driver, `zod`                                                 | DOM, React                                          |
| `@tauler/gateway`                     | core, data, `fastify`, `zod`; postgres and mongodb as optional peers, loaded on demand | DOM, React; never imported by browser code          |
| `@tauler/agent`                       | core + data (peers), `zod`                                                             | DOM, Node APIs; own mutation or query logic         |
| `@tauler/collab`                      | core (peer), `zod`                                                                     | DOM, Node APIs, a transport; own mutation logic     |
| `@tauler/mcp`                         | agent, core, data; gateway (`--config`) and picture (`--browser`) as optional peers    | DOM, React; the MCP SDK at runtime                  |
| `@tauler/picture`                     | agent (peer, types only); holds the viewer built into one page                         | Third-party packages at runtime                     |
| `@tauler/cli`                         | agent, mcp, core, data                                                                 | DOM, React; own mutation or query logic             |

No circular dependencies. Packages import each other by name; the `@tauler/source` export
condition resolves names to `src/` during development, tests and typechecking, and published
builds point at `dist/`.

## Dashboard document (`@tauler/core/src/schema.ts`)

One JSON object, versioned by an integer `schemaVersion` (currently `1`):

```jsonc
{
  "schemaVersion": 1,
  "id": "sales-overview",
  "metadata": { "title": "Sales overview", "description": "…" },
  "sources": { "salesFile": { "adapter": "json", "connectionRef": "sales-json" } },
  "datasets": {
    "byRegion": {
      "source": "salesFile",
      "query": { "path": "rows" },
      "transforms": [
        {
          "type": "aggregate",
          "groupBy": ["region"],
          "measures": [{ "field": "revenue", "operation": "sum", "as": "revenue" }]
        }
      ]
    }
  },
  "widgets": {
    "regions": {
      "type": "bar-chart",
      "title": "Revenue by region",
      "dataset": "byRegion",
      "encoding": { "x": { "field": "region" }, "y": { "field": "revenue" } }
    }
  },
  "layout": {
    "type": "grid",
    "columns": 12,
    "rowHeight": 72,
    "items": [{ "widgetId": "regions", "x": 0, "y": 0, "w": 6, "h": 4 }]
  },
  "theme": { "mode": "light" }
}
```

Design rules:

- **Maps keyed by id** for sources, datasets and widgets: ids are unique by construction, diffs
  stay local, JSON Pointers are stable (`/widgets/regions/encoding/y/field`).
- **Strict objects.** Unknown keys are errors, so a typo (`"titel"`) fails loudly instead of
  being silently dropped. Extension data goes in `widget.options`, validated by the widget type.
- **No secrets, no URLs.** A source names an adapter and a `connectionRef`; the host resolves it.
  Documents stay portable: reconnect them elsewhere by supplying a different resolver.
- **Portable visual semantics.** Widgets use Vega-Lite-style encodings (`field`, `type`:
  nominal/ordinal/quantitative/temporal), never ECharts options (ADR-0005).
- **Persistent state only.** Query results, loading state, selection and errors are runtime
  state and never enter the document.
- **Integrity beyond the schema** (`validate.ts`): references (dataset→source, widget→dataset,
  layout→widget), exactly one layout item per widget, no out-of-bounds or overlapping items, and
  widget config checked against its definition. Unknown widget types are kept with a warning so
  documents survive a trip through an environment that lacks a custom widget.
- **Migrations** (`migrate.ts`): `migrations[n]` upgrades version n to n+1; newer-than-supported
  documents are rejected with `UNSUPPORTED_SCHEMA_VERSION`. `dashboardJsonSchema()` exports JSON
  Schema for non-TypeScript consumers.

Optional report sections (phase 6, still `schemaVersion: 1`):

- `pages: [{ id, title }]` in tab order; layout items name their `page` (default: the first).
  Overlap is checked per page; removing a page that still has widgets fails (`PAGE_NOT_EMPTY`).
- `variables: { id: { type, multiple?, default?, title? } }`: view-time values. Datasets use
  `{ "$var": "id" }` as a whole JSON value in `query` or filter transforms ([ADR-0009](docs/adr/0009-report-variables.md)).
- `widgets[id].interactions.click: { variable, channel }`: a click sets the variable from the
  clicked value of that channel (a column name for tables).

Not in v1 yet: refresh policies, responsive layout overrides, page-scoped filters.

## Commands and history (`commands.ts`, `dashboard.ts`)

All mutations are commands: `{ type, payload }`, JSON-serializable. Each command definition has
a Zod payload schema (so agents can discover it) and an `apply` that mutates a private draft.

```
execute(cmd) = transaction([cmd])

transaction(cmds):
  revision check → clone current doc → for each cmd: parse payload, apply to draft
  → schema + reference validation of the final draft → freeze → commit as ONE undo step
  any failure → return { ok: false, errors } and leave the document untouched
```

- Validation runs once at the end, so commands inside a transaction may be ordered freely
  (add a widget, then the dataset it uses).
- Documents are deep-frozen; consumers cannot mutate them behind the engine's back.
- History stores whole immutable snapshots (bounded by `HISTORY_LIMIT`). Simpler and safer than
  inverse operations; revisit only if documents become large.
- `expectedRevision` gives optimistic concurrency (`REVISION_CONFLICT`); `dryRun` previews a
  change without committing it; `replace()` swaps in an imported document as an undoable step.
- `update` commands take an RFC 7386 JSON Merge Patch (`null` removes a key).
- Generated ids are deterministic (`kpi-1`, `revenue-copy-1`), so replaying a command log
  reproduces the same document (property-tested).

## Several people (`@tauler/collab`, [ADR-0016](docs/adr/0016-collaboration.md))

```
page: SharedDashboard = the hub's document + own changes not confirmed yet
        │ change { version, change }        ▲ changes { version, changes } to everyone
        ▼                                   │ refused { version, errors } to the sender
server: createHub(dashboard) ── the engine makes the change ── dashboard.subscribe → the app stores it
```

- A version counts changes. The hub takes a change only at its own version; a client that is behind
  catches up, puts its unconfirmed changes on top again and sends the first of them once more.
- `SharedDashboard` is a `Dashboard`: same commands, validation and events. The others' changes come
  as a `replace` event.
- Undo and redo travel as `edits`: `{ path, was, value }` per entry that the person's change touched,
  made only where the document still has `was`.
- Ids made for new widgets and pages carry the client's number (`newId` in core).

## Widgets

`WidgetDefinition` (core, headless): type, description, whether it needs a dataset, encoding
channels (required / accepted types), a Zod options schema and default size. `describeWidget()`
emits all of it with the options as JSON Schema — what an agent needs to configure a widget
without reading frontend code.

Renderers live in `@tauler/react` as a plain `Record<type, Component>`. Built-ins: `line-chart`,
`area-chart`, `bar-chart`, `histogram`, `box-plot`, `combo-chart`, `scatter-chart`, `pie-chart`, `funnel-chart`, `waterfall-chart`, `treemap`, `sunburst`, `sankey`, `heatmap`, `radar-chart`, `region-map`, `pin-map`, `timeline`, `candlestick-chart`, `kpi`, `gauge`, `table`,
`matrix`, `text`, `slicer`. Renderers
receive the current `variables` and a `setVariable` callback, which is how slicers and click
interactions filter other visuals. Hosts add their own by passing
`renderers={{ ...builtinRenderers, myType: MyComponent }}` and a matching definition in a custom
registry. The chart translation (`chartOptions.ts`) is a pure function from encoding + DataFrame
to an ECharts option, so the chart library is replaceable.

A widget with a missing dataset or required channel is valid with a warning (`MISSING_DATASET`,
`MISSING_CHANNEL`) and renders a "choose fields" placeholder, so visuals can be built step by
step. `widget.changeType` switches type keeping compatible bindings (x↔category, y↔value).

## Formatting (`@tauler/core/src/format.ts`)

Three layers, all plain document data validated by Zod ([ADR-0007](docs/adr/0007-schema-driven-formatting.md)):

| Layer          | Where            | Examples                                                              |
| -------------- | ---------------- | --------------------------------------------------------------------- |
| Report theme   | `document.theme` | palette, font family/size, page/widget/text colours, radius, gap      |
| General card   | `widget.style`   | title (show, colour, size, weight, align), background, border, shadow |
| Visual options | `widget.options` | legend, axes, data labels, series colours, number formats, rules      |

- Unset means "inherit": widget → theme → built-in default. Editors reset a value with a merge
  patch `null`.
- Colours are hex or `transparent` only, fonts match a safe pattern: no `url()`, no CSS
  injection through documents.
- Option schemas carry `.meta({ title, description, control })`; `optionsJsonSchema(def)` and
  `styleJsonSchema()` export them, and the editor's format pane is generated from that JSON
  Schema. A custom widget gets a format pane by declaring options; agents read the same schema.
- Conditional colours are declarative rule lists (`gt`, `lte`, … → colour), never expressions.

## Editor (`@tauler/react/editor`)

`<DashboardEditor dashboard provider />` is a separate entry point (the viewer never imports it).
It holds only UI state (selection, active dataset, preview mode); every change is a command, so
the editor, SDK, CLI and agents share validation, undo and `subscribe`. Canvas drag/resize is a
pointer layer over the viewer's CSS grid that commits one `layout.move`/`layout.resize` with
`collision: "push"` on release; arrows move, Shift+arrows resize, Delete removes, Ctrl+D
duplicates, Ctrl+Z/Y undo/redo. Hosts own persistence and data access (`toolbar`, `permissions`
props). `apps/studio` is such a host: files in IndexedDB, `file:<name>` connection refs,
localStorage autosave. Hosts can also supply `emptyCanvas` and `renderVisualLabel` presentation
slots without changing editor behavior or accessibility. `emptyCanvas` may receive an add-visual
callback, which is absent when `canAddWidgets` is disabled. The optional `onDatasetOpen`
callback lets narrow layouts reveal the preview drawer when a dataset is selected.

The ribbon under the toolbar is data: tabs of captioned groups of items, each a button or a
rendered control that gets a `RibbonContext` and changes the document through `run`. Its value
controls come from the same JSON Schema as the format pane, and its field wells are the inspector's.
A tab with `when` shows only while that holds, as Visual does for the selected visual. Hosts pass
`ribbon={false}` to hide it or their own tabs, built from `defaultRibbonTabs` and `ribbonItems`, to
replace it.

The data panel and the inspector are closed until the ribbon's buttons open them, or start open with
`panels`. In a narrow editor (a container query, so a host's own sidebar counts) they float over the
canvas, one at a time. Without a ribbon nothing could open them, so both stay.

## Data layer (`@tauler/data`)

```
DashboardViewer ──runDataset(doc, id, {signal})──▶ DatasetProvider
                                                     │ (implemented by createDataEngine, or by the host)
                                                     ▼
       source.adapter ─▶ adapter registry ─▶ ConnectionResolver(connectionRef) ─▶ adapter.connect
                                                     │
                     dataset.query ─▶ adapter.querySchema ─▶ adapter.query ─▶ DataFrame
                                                     │
                                   row limit ─▶ declarative transforms ─▶ DataFrame
```

- **`DataFrame`**: `{ fields: [{ name, type, nullable }], columns: { name: values[] }, rowCount }`.
  Logical types: string, integer, number, boolean, date, timestamp, json, null. Values keep
  their JSON form; dates stay ISO strings. Columnar so it maps onto Apache Arrow later without a
  public API change.
- **Adapters** declare `capabilities`, a `configSchema` (validated against what the resolver
  returns) and a `querySchema` (validated against the dataset's `query`). Native queries are
  kept: SQL for SQL sources, pipelines for MongoDB, paths for JSON. No universal query language.
- **Engine guarantees**: timeouts (default 30 s), caller cancellation via `AbortSignal`, row
  limit (default 100k, truncation is reported), one connection per adapter+ref shared by
  concurrent requests with its own lifetime (one cancelled request cannot break the others),
  structured errors (`QUERY_FAILED`, `QUERY_TIMEOUT`, `QUERY_CANCELLED`, `INVALID_QUERY`,
  `INVALID_FIELD_REFERENCE`, …), never echoing connection config.
- **Transforms**: an adapter's optional `pushDown` folds the leading ones into the native query
  (PostgreSQL, MongoDB); the rest run in memory (filter, sort, limit, select, calculate and bin on
  columns; rename, aggregate and join on row objects). `calculate` evaluates a safe
  expression (AST walker, no eval); `join` runs the other dataset and hash-joins it
  ([ADR-0011](docs/adr/0011-analytics.md)).

### Variables at run time

`runDataset(doc, id, { signal, variables })`: the engine resolves values (runtime over document
defaults, each type-checked), binds `$var` placeholders, drops filter transforms whose variable is
unset, then validates the bound query with the adapter's schema. The gateway's run endpoint takes
`variables` in its body; `createHttpProvider` sends them. In the viewer, `useDatasets` keys each
dataset on its definition plus the values of the variables it uses, so a slicer reruns only the
datasets it filters, and only datasets on the current page run.

### Gateway (`@tauler/gateway`, [ADR-0008](docs/adr/0008-gateway.md))

```
browser: DashboardViewer / DashboardEditor ── createHttpProvider ──HTTP──▶ gateway
  POST /v1/datasets/run      { document, datasetId }  → { ok, frame, truncated } | { ok:false, errors }
  POST /v1/sources/describe  { document, sourceId }   → { ok, description }      | { ok:false, errors }
  GET  /v1/capabilities      adapters (+ query JSON Schemas), connection names
gateway: parseDashboard → pin source to a configured connection (same adapter)
         → authorize(request, action) → data engine (timeouts, row limit) → redact errors
```

HTTP status follows the first error (404 unknown dataset, 502 `QUERY_FAILED`, 504 timeout, 422
other validation); the body is always the same `DatasetResult` shape the engine returns. A client
disconnect aborts the query (PostgreSQL: `pg_cancel_backend`; MongoDB: driver abort).

The viewer runs each referenced dataset once, keyed by its definition: layout or title edits do
not refetch; superseded runs are aborted and their late results ignored.

## Interfaces

| Interface                                                | Status      |
| -------------------------------------------------------- | ----------- |
| TypeScript SDK (`@tauler/core`, `@tauler/data`)          | Implemented |
| React viewer (`@tauler/react`)                           | Implemented |
| Visual editor (Studio, `DashboardEditor`)                | Implemented |
| HTTP gateway (`@tauler/gateway`, `tauler-gateway`)       | Implemented |
| CLI (`@tauler/cli`, `tauler`)                            | Implemented |
| Agent tools (`@tauler/agent`)                            | Implemented |
| MCP server (`@tauler/mcp`, `tauler-mcp`, stdio and HTTP) | Implemented |
| Pictures for agents (`@tauler/picture`)                  | Implemented |
| Collaboration (`@tauler/collab`)                         | Implemented |

All interfaces wrap the same `Dashboard` engine and data engine. None may implement its own
mutation logic. The CLI and MCP server reach databases and APIs only through a gateway (remote, or
started in-process from its config), so they inherit its guarantees ([ADR-0010](docs/adr/0010-cli-and-mcp.md),
[ADR-0013](docs/adr/0013-agent-and-mcp-packages.md)). The MCP server also reads the CSV and JSON
files of one folder when started with `--data` ([ADR-0014](docs/adr/0014-agent-parity.md)).

Agents read the numbers of a visual through `visualValues` in `@tauler/data`. KPIs, histograms, box plots and the
grouping of rows use one function for both; for the rest, `packages/react/src/values.test.tsx` holds it to what each
renderer draws, so a new visual, or a change to how one adds up, belongs in both.

A picture shows what the viewer shows: `@tauler/agent` reads the data of the page's `datasetRuns`, the same
function the viewer's `useDatasets` uses, and `@tauler/picture` hands document and data to the viewer in
an installed browser that has no network ([ADR-0015](docs/adr/0015-dashboard-picture.md)).

## Security boundaries

- Dashboard documents are untrusted: `parseDashboard`/`openDashboard` validate everything,
  strict schemas reject unknown keys, nothing in a document is evaluated as code, text widgets
  render through React (escaped), table cells are strings.
- Credentials and URLs live in the host's `ConnectionResolver`, not in documents. Connection
  config errors list problems without values.
- Gateway: documents may only name configured connections, for the adapter they are configured
  for; destinations and credentials come from operator config. Errors are scrubbed of config
  strings; logs carry no headers or bodies; bodies are capped (1 MiB default); CORS is an
  allowlist; auth is required except on loopback (CLI). The REST adapter refuses paths outside its
  base URL and redirects. Database writes are blocked by the adapters (READ ONLY transaction;
  forbidden MongoDB operators) and should also be blocked by read-only database users.
- Report variables reach adapters only as typed JSON values (strings, numbers, booleans, ISO
  dates, or lists of them) replacing whole value nodes: never concatenated into SQL or other query
  text, never objects (no MongoDB operator injection). The bound query still goes through the
  adapter's own validation (forbidden operators, base-URL checks).
- Not yet: rate limiting, per-user concurrency caps, IP allowlists for configured destinations.
- Agents (CLI, MCP) change documents only through validated commands (structured errors, dry
  runs, revision checks, undo), can be limited to dry runs (`--read-only`), and every MCP change
  attempt is audited on stderr. They see data only through a gateway or in the `--data` folder, never credentials; a
  gateway started from a config file listens on loopback behind a random per-process token.

## Key decisions

See [docs/adr](docs/adr). Summary:

1. Framework-first monorepo; apps consume public APIs ([0001](docs/adr/0001-framework-first-architecture.md)).
2. Strict, versioned JSON document with id-keyed maps ([0002](docs/adr/0002-dashboard-document-model.md)).
3. Command-based mutations, snapshot history, atomic transactions ([0003](docs/adr/0003-command-based-mutations.md)).
4. Capability-based adapter protocol with host-resolved connections ([0004](docs/adr/0004-data-adapter-protocol.md)).
5. Headless widget metadata, swappable renderers, ECharts behind a pure translation ([0005](docs/adr/0005-widget-renderer-abstraction.md)).
6. Tooling: pnpm workspaces, TypeScript strict, Biome, Vitest; no Turborepo yet ([0006](docs/adr/0006-tooling.md)).
7. Schema-driven formatting: widget options double as the format pane ([0007](docs/adr/0007-schema-driven-formatting.md)).
8. Gateway serves the provider protocol; credentials stay server-side ([0008](docs/adr/0008-gateway.md)).
9. Report variables are typed JSON values bound into native queries ([0009](docs/adr/0009-report-variables.md)).
10. CLI and MCP server are thin wrappers; data goes through a gateway ([0010](docs/adr/0010-cli-and-mcp.md)).
11. Calculated fields, joins and push-down without a second engine ([0011](docs/adr/0011-analytics.md)).
12. A hub orders the changes of several people; not a CRDT ([0016](docs/adr/0016-collaboration.md)).
