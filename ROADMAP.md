# Roadmap

Each phase ends with a working, tested vertical slice. Status as of v0.1 (unreleased).

| Phase | Scope                                                                          | Status               |
| ----- | ------------------------------------------------------------------------------ | -------------------- |
| 0     | Architecture, ADRs, monorepo, tooling, CI                                      | **Done**             |
| 1     | Headless core: schema, validation, commands, transactions, undo/redo           | **Done**             |
| 2     | Data engine: adapter protocol, DataFrame, memory/JSON/CSV adapters, transforms | **Done**             |
| 3     | React viewer: grid layout, 7 widget types, formatting, themes, loading/error   | **Done**             |
| 4     | Tauler Studio: visual editor with a schema-driven format pane                  | **Done** (first cut) |
| 5     | Gateway + PostgreSQL / MongoDB / REST adapters                                 | Planned              |
| 6     | CLI + MCP server                                                               | Planned              |
| 7     | Variables, global filters, interactions, DuckDB                                | Planned              |
| 8     | Public release: npm, docs site, playground                                     | Planned              |

## Done

- Document schema v1 (Zod, JSON Schema export), strict parsing, migrations framework.
- Reference, layout (bounds, overlap, one item per widget) and widget-config validation with
  structured issues (`code`, JSON Pointer `path`, `details`).
- 17 commands; atomic transactions; undo/redo; revision checks; dry runs; change subscriptions;
  deterministic id generation. Property tests: committed documents always valid, failures change
  nothing, undo-all restores the start, replays are deterministic.
- Widget metadata for 7 types (line, bar, scatter, pie/doughnut, KPI, table, text) with
  `describeWidget()` for agents.
- DataFrame with type inference; memory, JSON and CSV adapters (RFC 4180, delimiter sniffing,
  comma decimals in `;` files); data engine with timeout,
  cancellation, row limit, shared connections, schema discovery.
- Declarative transforms: select, rename, filter, sort, limit, aggregate.
- `<DashboardViewer>` with per-widget error isolation, field-reference checks, dataset dedupe,
  stale-result protection, light/dark/system theme, narrow-screen stacking.
- Example: local JSON → adapter → document → viewer, with SDK-driven edits, undo, import/export.
- **Formatting model** (Power BI-style "format pane", see [ADR-0007](docs/adr/0007-schema-driven-formatting.md)):
  per-visual options for legend, axes (title, range, gridlines, label rotation, number format),
  data labels, series colours, line/bar/pie/scatter specifics, KPI and table conditional colours;
  a "General" card on every visual (title, background, border, padding, shadow); a report theme
  (palette, fonts, colours, radius, spacing). All of it is document data validated by Zod.
- `widget.changeType` (switch visual, keep compatible field bindings); `layout.move`/`resize`
  with `collision: "push"`; incomplete visuals are warnings, so they can be built step by step.
- **`DashboardEditor`** (`@tauler/react/editor`, separate entry point): drag/resize canvas
  (pointer layer over the CSS grid, keyboard move/resize/delete/duplicate), field wells, a format
  pane generated from each widget's JSON Schema, theme editor, dataset browser and data preview
  with query/transform editing, undo/redo, preview mode, permissions.
- **`apps/studio`**: browser-only app: CSV/JSON import (files kept in IndexedDB, documents only
  hold a `file:` connection ref), localStorage autosave, open/export/new.
- Playwright E2E for Workflow A (import CSV → chart → format → move → undo → export → reload →
  reopen) plus component tests for the editor.

## Next: rest of the first milestone

1. Report pages (tabs) and slicer/filter visuals, so a Studio report is more than one page
   (depends on phase 7 variables for cross-filtering).
2. Conditional formatting by gradient/scale (today: rule lists), more visuals (area/combo,
   gauge, matrix).
3. Editor polish: multi-select, snapping guides, copy/paste between dashboards, a field list
   with drag-to-well.

## Later phases (summary)

- **5 – Gateway:** Fastify service implementing a `DatasetProvider` protocol over HTTP;
  connection resolution from server config; PostgreSQL (read-only transactions), MongoDB
  (aggregation pipelines), REST (allowlisted destinations, SSRF protection); auth hooks; adapter
  contract test suite; real-database integration tests via local containers.
- **6 – Agent interfaces:** CLI (`tauler dashboard validate|inspect|apply`, `--json` output,
  exit codes) and MCP server (stdio) exposing discovery (sources, schemas, widget types), a
  generic validated `execute`/`transaction` tool with `dryRun` and `expectedRevision`, query
  preview with row/time limits, undo. Both thin wrappers over the existing engines.
- **7 – Analytics:** variables and global filters (dependency graph so only affected datasets
  rerun), widget interactions, calculated fields with a safe expression language (no JS eval),
  DuckDB/DuckDB-WASM for joins across sources.
- **8 – Release:** npm publishing (verify scope availability first), docs site, playground,
  Docker image for the gateway, release automation, benchmarks.

## Deliberately deferred

Power BI parity, DAX/Power Query, semantic modeling, real-time collaboration/CRDTs, marketplace,
multi-tenant cloud, Kubernetes-first deployment, custom chart/database engines, arbitrary code
execution in documents.

## Known limitations

- Transforms are in-memory and row-based; large datasets should be aggregated at the source.
- The example bundle is ~890 kB minified (~290 kB gzip), mostly ECharts and React; lazy-loading
  chart renderers is a phase 8 task once real bundle measurements exist.
- Tables are not virtualized (first 200 rows shown by default).
- The JSON adapter's `url` mode has no destination policy; do not expose it server-side until the
  gateway adds one.
- Studio keeps imported files in one browser (IndexedDB); a document exported from it needs the
  same files re-imported, or a host resolver for its `file:` refs, elsewhere.
- Bundle sizes: viewer example ~890 kB, Studio ~960 kB minified; no code splitting yet.
- E2E covers one Chromium workflow; no cross-browser or touch-drag runs.
- Text widgets are plain text; Markdown (with sanitization) is not implemented.
