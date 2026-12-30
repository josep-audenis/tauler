# Roadmap

Each phase ends with a working, tested vertical slice. Status as of v0.1 (unreleased).

| Phase | Scope                                                                          | Status               |
| ----- | ------------------------------------------------------------------------------ | -------------------- |
| 0     | Architecture, ADRs, monorepo, tooling, CI                                      | **Done**             |
| 1     | Headless core: schema, validation, commands, transactions, undo/redo           | **Done**             |
| 2     | Data engine: adapter protocol, DataFrame, memory/JSON/CSV adapters, transforms | **Done**             |
| 3     | React viewer: grid layout, 7 widget types, formatting, themes, loading/error   | **Done**             |
| 4     | Tauler Studio: visual editor with a schema-driven format pane                  | **Done** (first cut) |
| 5     | Gateway + PostgreSQL / MongoDB / REST adapters                                 | **Done**             |
| 6     | Report features: pages, variables, slicers, cross-filtering, gauge, scales     | **Done** (first cut) |
| 7     | CLI + MCP server                                                               | **Done** (first cut) |
| 8     | Analytics: calculated fields, joins across sources, push-down                  | **Done** (first cut) |
| 9     | Public release: npm, docs site, playground                                     | In progress          |
| 10    | Agent interfaces: MCP over HTTP, permission policies, audit log, prompts       | **Done** (first cut) |
| 11    | Visuals: area and combo charts, matrix, date-range slicer, selection highlight | **Done** (first cut) |
| 12    | Studio with real data: gateway connection, transform builder, field drag       | **Done** (first cut) |
| 13    | Markdown text boxes                                                            | **Done**             |
| 14    | Performance: column-based transforms, windowed tables                          | **Done**             |
| 15    | Data: distinct count, date periods, Top N + Other, contains                    | **Done**             |
| 16    | Slicers: value labels, counts, relative date presets, number ranges            | **Done**             |
| 17    | KPI comparison, formats, automatic titles, field groups, cancel, palette drag  | **Done**             |
| 18    | Everyday charts: funnel, treemap, heatmap, radar                               | **Done**             |
| 19    | Maps: region map, pin map, zoom and pan                                        | **Done**             |
| 20    | Histogram, waterfall and box plot                                              | **Done**             |
| 21    | Sankey, sunburst and deeper treemaps                                           | **Done**             |
| 22    | Timeline (Gantt) and candlestick                                               | **Done**             |
| 23    | Integrations: grouping in visuals, cross-filters, autosave, any schema library | **Done**             |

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
  with query/transform editing, undo/redo, preview mode, permissions. A ribbon (Home, Insert,
  Design, Visual) formats the selected visual and the theme; hosts can hide it or supply their own tabs.
- **`apps/studio`**: browser-only app: CSV/JSON import (files kept in IndexedDB, documents only
  hold a `file:` connection ref), localStorage autosave, open/export/new. Studio and the demo
  share the editor's illustrated visual picker and its floating panels on narrow screens.
  Studio includes quick actions for importing data and adding the first visual on each page.
  Dropping a CSV or JSON file anywhere on the window imports it.
- Built-in visuals share responsive styling, chart transitions with reduced motion support,
  interactive date trends for KPIs and local table sorting. Viewer charts and grids expand
  into a dialog that keeps the dashboard's active filters.
- Playwright E2E for Workflow A (import CSV → chart → format → move → undo → export → reload →
  reopen) plus component tests for the editor.
- **Gateway** (`@tauler/gateway`, [ADR-0008](docs/adr/0008-gateway.md)): Fastify service serving the
  `DatasetProvider` protocol over HTTP (`/v1/datasets/run`, `/v1/sources/describe`,
  `/v1/capabilities`). Connections and credentials live in server config (`{"$env": …}`), are
  pinned per source (`UNKNOWN_CONNECTION`, `CONNECTION_ADAPTER_MISMATCH`) and are scrubbed from
  every error. Bearer-token auth with per-connection `authorize` hooks (no auth only on loopback),
  CORS allowlist, body limit, client disconnects cancel queries. `tauler-gateway` CLI.
- **`createHttpProvider`** in `@tauler/data`: the browser-side client; the viewer and editor work
  unchanged against a gateway.
- **`@tauler/postgres`**: native SQL in a READ ONLY transaction, single statement, row limit pushed
  into the query, server-side cancellation (`pg_cancel_backend`) and `statement_timeout`, type
  mapping to logical types, discovery from `information_schema`.
- **`@tauler/mongodb`**: aggregation pipelines with write/JavaScript/introspection operators
  rejected at any depth (`$out`, `$merge`, `$function`, `$where`, …), server-side `$limit` and
  `maxTimeMS`, abort via the driver, BSON → JSON values, sampled discovery.
- **`rest` adapter** (`@tauler/data`): JSON APIs under a configured base URL; paths that leave it
  (`..`, encoded dots, absolute URLs) and redirects are refused (SSRF boundary).
- **Adapter contract checks** (`adapterContractProblems`, `frameProblems`) run against all six
  adapters; PostgreSQL, MongoDB and gateway integration tests run against real servers
  (`docker compose up` locally, service containers in CI).
- `examples/gateway`: one dashboard mixing PostgreSQL and MongoDB through the gateway.

### Phase 6: report features (first cut)

- **Report pages**: `pages` in the document, `page` on layout items, `page.add/update/move/remove`
  commands (removing a page with widgets fails with `PAGE_NOT_EMPTY`), overlap checked per page.
  The viewer shows tabs and runs only the current page's datasets.
- **Variables** (ADR-0009): typed report values (`string`, `number`, `date`, `boolean`, single
  or list) with defaults, `variable.add/update/remove`. Datasets use `{ "$var": "id" }` as a whole
  JSON value in their native query (SQL `params`, pipeline stages, REST `params`) or in filter
  transforms. Values are type-checked at every entry point, bound as JSON values (never into query
  text), and only datasets that use a changed variable rerun. Unset means "no filter": filter
  transforms bound to it are skipped; adapters receive `null`.
- **Slicer** visual (list, buttons, dropdown; multi-select for list variables; free input without a
  field) and **cross-filtering**: `interactions.click` on bar, line, scatter and pie charts and on
  table rows sets a variable, toggling the clicked value. Works in the viewer and on the editor
  canvas.
- **Gauge** visual (aggregate, min/max, target marker, conditional colours) and **colour scales**
  (gradient backgrounds with automatic text contrast) for table columns.
- Editor: page tabs (add, double-click to rename, delete), a Variables section in the data panel,
  "On click" settings in the inspector, a variable picker for slicers, moving widgets between pages.
- `examples/gateway` is now a two-page report whose region slicer reaches PostgreSQL as a `$1`
  array parameter.

### Phase 7: CLI and MCP server (first cut)

- **`@tauler/cli`** with the `tauler` binary ([ADR-0010](docs/adr/0010-cli-and-mcp.md)): `validate`,
  `inspect` (dependencies between datasets, variables and widgets, plus a file hash), `apply`
  (atomic command transactions from a file or stdin, `--dry-run`, `--expected-hash`), `schema`
  (document, commands, widgets, theme as JSON Schema), `query` (dataset preview with variables,
  row and time limits). `--json` everywhere; exit codes 0/1/2/3.
- **MCP server** (`tauler mcp <file>`, stdio): discovery (`inspect_document`, `get_document`,
  `list_widget_types`, `list_commands`), `execute` with `dryRun` and `expectedRevision`,
  `undo`/`redo`, `preview_dataset` and `describe_source`. Outside edits to the file are picked up
  as undoable changes; `--read-only`; change attempts audited on stderr.
- Data access only through a gateway: a running one (`--gateway`) or one started in-process from
  its config file (`--config`), so agents get the gateway's read-only, credential-free guarantees.
- `describeCommands()` in core: every command's payload as JSON Schema.
- **Analytics** ([ADR-0011](docs/adr/0011-analytics.md)): `calculate` transform with a safe
  expression language (parser + AST walker, no eval, whitelisted functions, SQL-like nulls);
  `join` transform combining datasets from any sources (inner/left hash join, row-capped,
  cycle-checked); adapter `pushDown` hook, implemented by PostgreSQL (WHERE/GROUP BY/ORDER BY/LIMIT
  in parameterized SQL) and MongoDB (`$match`/`$project`/`$sort`/`$limit`), with equivalence
  tests against live databases.

### Phase 10: agent interfaces (first cut)

- **MCP over Streamable HTTP** (`tauler mcp <file> --http`, [ADR-0012](docs/adr/0012-agent-interfaces.md)):
  stateless JSON at `POST /mcp`; bearer token (`TAULER_MCP_TOKEN`) required off loopback; Host
  check on loopback against DNS rebinding; browser (Origin) requests refused; 1 MiB bodies. All
  clients share one document, history and call queue.
- **Permission policies** (`--policy`): allow/deny lists for tools (hidden when not permitted) and
  command types (`COMMAND_NOT_ALLOWED`, dry runs included); undo/redo cannot revert or replay a
  step with a refused type or an outside edit. Unknown names are rejected at startup.
- **Persistent audit log** (`--audit-log`): JSON lines, owner-only file, start entry, client
  address over HTTP; no payloads or data.
- **MCP resources** (`tauler://document`, `tauler://schema/*`) and **prompts** (`build_dashboard`,
  `review_dashboard`).

### Phase 20: distribution and change

- **`bin` transform**: groups a number into equal ranges, by how many (with round limits) or by width. A value
  on a limit belongs to the range that starts there, ranges without rows are kept, and values that are no
  finite number share one last row. It runs in memory, after what the database can do.
- **Histogram** (`histogram`): touching bars over those ranges, counting rows or aggregating a measure. It is a
  type of its own because it needs one number from the raw rows, not a category and a total.
- **Waterfall chart** (`waterfall-chart`): rises, falls and an optional total, in the order of the data and
  across zero. Rises are hollow, falls filled and the total striped.
- **Box plot** (`box-plot`): median, interpolated quartiles, whiskers up to 1.5 times the box and outliers, from
  the raw rows.
- Rows without a number are counted under the three charts, and a note says when the row limit cut the data.
- Left out: filtering by clicking a histogram's bar (a click sets one variable, a range needs two), working out
  ranges or quartiles in the database, a density curve or several series in a histogram, subtotals inside a
  waterfall, other whisker rules, horizontal versions, and text alternatives for screen readers.

### Phase 21: flows and hierarchies

- **Sankey diagram** (`sankey`): bands as wide as the amount that flows from one place to another. Flows that
  go in a circle cannot be drawn: the widget names the places instead. At most 500 flows between 100 places
  are drawn, the largest, and a note says so.
- **Sunburst** (`sunburst`): one to four levels of categories as rings. Without a variable to set, a click zooms
  in on a part and the centre goes back. **Treemaps** take the same four levels.
- Rows whose last levels are empty end where they are: empty rings in a sunburst, a rectangle of their own in
  a treemap. Totals of zero or less and rows without a number are counted under the charts.
- **Many categories:** pie, funnel, waterfall, box plot, treemap, sunburst and radar charts draw at most 1000
  parts, and line, area, bar and scatter charts at most 1000 series, and pin maps 1000 groups. A note says so. With 20,000 IDs as
  categories they took 1 to 7 seconds, and now take at most 0.2 (a pin map with 20,000 groups: 10 seconds, now 0.4).
- A measure of a `bin` transform with the name of one of its limits is an error (`MEASURE_NAME_TAKEN`), and a
  box plot with its axis limits the wrong way round keeps its outliers.
- Left out: flows that go back in a sankey, vertical sankeys, moving bars or choosing their order and column, colour by
  a measure, saving the zoom of a sunburst, zooming a treemap, clicking or zooming from the keyboard, text
  alternatives for screen readers, and a limit for the categories of bar, combo and heatmap charts: the same ID as
  category and series is still slow.

### Phase 23: what an integration needed

From the feedback of a product that embeds Tauler (issue 68).

- **Editor:** a ribbon, field labels, dates grouped by a period and measures summarised on the visual itself,
  "Filter other visuals" in one step, defaults for date variables, `canEditWidgets`, and `createAutosave`.
- **Data:** `between`, `isEmpty` and `notEmpty` filters, pushed down to PostgreSQL and MongoDB; empty values in
  lists; `format` and `origin` of fields; relative dates as defaults; `starterDocument`.
- **Viewer:** a click on a period sets its first and last day; slicers keep every value when their own variable
  filters their dataset; pages in tables; empty values can be picked in slicers.
- **Adapters:** schemas of any library with the Standard Schema interface, a guide for agents and a page of
  documentation whose example is tested.
- Left out: fiscal years, periods in a KPI or a table, and picking several periods with clicks.

### Phase 26: editing together (first cut)

- **`@tauler/collab`:** a hub on the host's server orders the changes of several people, and a shared dashboard in
  each page follows it, through lost connections too ([ADR-0016](docs/adr/0016-collaboration.md)).
- **Undo** takes back a person's own changes only, and leaves alone what others changed since.
- **Editor:** what the others have selected is outlined, with their names (`peers`, `onSelectionChange`).
- **`examples/collab`:** a page and a WebSocket server.
- Left out: a Share button in Studio, mouse cursors, comments, and joining through the MCP server.

### Phase 25: agents that see

- **`read_dashboard`:** the numbers each visual shows, grouped, combined and filtered as people see them.
- **`view_dashboard`:** a picture of a page or of one visual, filtered and in either theme, for agents of the
  MCP server (`--browser`) and of your own assistant (`picture`).
- **`@tauler/picture`:** draws it with an installed Chrome, Edge or Chromium that has no network
  ([ADR-0015](docs/adr/0015-dashboard-picture.md)).
- Left out: images or PDF for people, and comparing pictures.

### Phase 24: an editor with more canvas

- **Ribbon:** every visual with its picture, grouped by what it is for; a Visual tab with the type, title and
  fields of the selected visual; themes to choose from.
- **Side panels:** closed until the ribbon opens them, floating over the canvas in a narrow editor; `panels`
  starts with them open.

### Phase 22: time

- **Timeline** (`timeline`): one bar per row from a start to an end date, coloured by an optional
  group, with a line for today that can be turned off. Items without an end date are striped and point
  on. Rows whose dates are missing, unreadable or reversed are counted and named, never dropped silently.
- It is an HTML table, not an ECharts series, so names and dates are text for screen readers and lists of
  thousands of rows render only what is in view. The list is one Tab stop with arrow keys inside.
- **Candlestick chart** (`candlestick-chart`): opening, highest, lowest and closing price per period.
  Rises are hollow and falls filled. With more candles than fit (about 100 in half a page) they are drawn
  alike, in one colour, and a note says so. Rows that make no candle are counted.
- A date without a time is the same calendar day in every time zone, and an end date includes its day.
- Left out: several bars on one line, dependencies, milestones and progress inside a bar, editing dates by
  dragging, zooming the dates, sorting or highlighting what ends soon in the widget (sort the dataset),
  hiding a group by clicking the timeline's legend, zooming candles, trading volume and moving averages, combining candles into
  longer periods, and a text alternative for candlesticks.

### Phase 19: maps

- **Region map** (`region-map`): countries coloured by an aggregated measure, matched by ISO code,
  English name or a short alias list. Values that match nothing are listed; countries without data
  are hatched, so they never look like a zero.
- **Pin map** (`pin-map`): one circle per row at its latitude and longitude, with optional label,
  colour and size. Rows that cannot be placed are counted, never drawn at 0, 0.
- Borders from Natural Earth, bundled and loaded with the first map. Apps add or replace maps in
  code with `mapRenderers()`; documents name a map and never carry one.
- Zoom and pan with buttons that work from the keyboard, or by dragging with a mouse. In the
  viewer, the wheel and touch always scroll the page. Screen readers get a list of places and values.
- Left out: provinces or states in the built-in map, country names in languages other than English,
  address lookup, street or satellite tiles, grouping nearby pins, colouring pins by a measure,
  pinch zoom, saving the zoom in the document, and clicking regions or pins from the keyboard
  (slicers do that). Text alternatives for the other charts are still missing.

### Phase 18: everyday charts

- **Funnel** (`funnel-chart`), **treemap** (`treemap`, one or two levels), **heatmap** (`heatmap`,
  two categories coloured by a measure) and **radar chart** (`radar-chart`, three to eight measures).
- Each has automatic titles, `theme.labels`, suggested fields, click-to-filter and selection
  highlight. The editor offers only categories as click channels.
- Measured again and not kept: loading the new charts apart from the rest. It saves about 25 kB
  gzip for dashboards without them and costs about 5 kB for dashboards with them.

### Phase 17: KPIs, formats and editing

From [#27](https://github.com/josep-audenis/tauler/issues/27):

- KPI comparison: this month, quarter or year so far against the same days of the previous one,
  and against a target, coloured by "higher is better".
- Number formats: `compact` for any style (e.g. `$1.2B`) and a `date` style; table
  `columnFormats`; a `description` on every widget.
- `autoTitle()`: titles built from a widget's fields; the editor keeps them in step until the user
  types one.
- Dataset `fieldInfo`: groups and hints for fields in the editor. Labels added later, from
  [#68](https://github.com/josep-audenis/tauler/issues/68).
- `beginEdit()`: Cancel for an edit mode. Dragging visuals from the palette onto the canvas.
- Not done: automatic KPI context lines.
- Left to hosts: per-user data access, a dashboard switcher and converting their saved format.

### Phase 16: slicers and value labels

From [#27](https://github.com/josep-audenis/tauler/issues/27):

- `theme.labels`: text for empty and true/false values in tables, matrices, charts and slicers;
  clicks still set the raw value.
- Slicer `showCounts`: rows per value, e.g. "North (12)".
- Date-range `presets`: last 7 and 30 days, month, quarter and year to date, last 12 months.
  Added later: last month, quarter and year, this quarter, next 30 and 90 days.
- `number-range` slicer style: minimum and maximum variables for `gte` / `lte` filters.

### Phase 15: data for business dashboards

From [#27](https://github.com/josep-audenis/tauler/issues/27):

- `countDistinct` aggregate (pushed down to PostgreSQL as `count(distinct …)`).
- `date_trunc('year' | 'quarter' | 'month', date)` and `quarter(date)` for grouping by period;
  a click on a period filters other datasets through a period field and an `eq` filter. `'week'`
  (from Monday) and `'day'` added later, from [#68](https://github.com/josep-audenis/tauler/issues/68).
- `top` transform: keep the top N rows by a measure and merge the rest into "Other".
- `contains` for filters (case-insensitive) and colour rules; colour rules also match text
  with `eq`.

### Phase 14: performance

- Filter, sort, limit, keep fields and calculated fields work on columns instead of row objects:
  on 100,000 rows, filter 24 → 3 ms, sort 135 → 47 ms, calculate 95 → 37 ms (same machine).
- Tables past 100 rows render only the rows in view (`aria-rowcount` keeps the full count).
- Measured and not kept: splitting ECharts per chart type (saves 3–12 kB gzip for dashboards with
  an axis chart, costs more with every type). The main bundle is mostly React DOM and Zod.

### Phase 13: Markdown text boxes

- Text boxes take `"markdown": true`: CommonMark (via `mdast-util-from-markdown`, loaded on first
  use) rendered as React elements. Raw HTML shows as text, links must be `http(s)` or `mailto`
  and open with `noopener noreferrer`, images show their alt text (no third-party requests).
- Not supported: GitHub extensions (tables, task lists, strikethrough).

### Phase 12: Studio with real data (first cut)

- **Gateway connection** in Studio: URL and optional token (kept in the tab, never in the
  document); the gateway's connections become sources, browsed into datasets as before. File
  sources keep running in the browser (`routeProviders` in `@tauler/data` sends each source to
  its provider).
- **Transform builder** in the data drawer: filter (typed value or a variable), sort, keep first
  rows, calculated field, group and summarise, keep and rename fields, join; reorder and remove
  steps. Each change is one undoable command; JSON editing stays available.
- **Field drag:** the active dataset lists its fields; drop one on a visual's field well (it
  brings its dataset along).

### Phase 11: visuals (first cut)

- **Area chart** (`area-chart`): filled lines, optionally stacked, fill opacity.
- **Line and column chart** (`combo-chart`): columns for `y`, a line for `y2`, the line on its
  own axis by default.
- **Matrix** (`matrix`): pivot of a measure by `rows` and optional `columns`, any aggregation,
  row and column totals computed from the raw values, colour scale, row headers as click targets.
- **Date-range slicer** (slicer `style: "date-range"`): two dates setting two variables (`variable`
  and `endVariable`); datasets filter with `gte` / `lte`, and an empty date skips its filter.
- **Selection highlight:** charts with a click interaction dim the categories, slices or series
  that are not selected.

### Before the first release: dependency review

- **`@tauler/agent`** (platform-free agent tools, policies, audit entries) and **`@tauler/mcp`**
  (hand-written MCP protocol over stdio and HTTP, `tauler-mcp`), split out of the CLI
  ([ADR-0013](docs/adr/0013-agent-and-mcp-packages.md)). The MCP SDK is only a test dependency.
- PostgreSQL and MongoDB adapters are optional peers of the gateway, loaded on demand.
- Third-party packages installed: CLI and MCP 159 → 1, gateway 74 → 49 plus the drivers used.

## Phase 9 (release), in progress

Done:

- Release tooling: package metadata, Changesets versioning, a manual publish-only release
  workflow with npm trusted publishing (see CONTRIBUTING.md).
- **Product site** (`apps/docs`, VitePress) with an example and the JSON of every visual, linked
  filters, illustrated CSV, PostgreSQL and MongoDB examples, a local preview / apply / undo
  cycle, searchable guides and a four-page sample dashboard that uses every built-in visual at
  `/playground/?demo` that runs independently of the Studio
  playground's autosave at `/playground/`. Built by `pnpm build:site` and deployed by Cloudflare Pages at
  [tauler.josepaudenis.com](https://tauler.josepaudenis.com).
- **Gateway Docker image** (`docker/gateway.Dockerfile`): non-root, read-only config mount,
  health check; CI builds it and checks health, auth and the user.
- **Benchmarks**: `pnpm bench` times the in-memory transforms on 100k rows.
- ECharts is loaded with the first chart (initial bundle 968 → 394 kB minified for the basic
  example). E2E now runs against a production build of Studio.

- **npm:** 0.1.0 of core, data, react, postgres, mongodb, gateway and cli published
  (2026-12-14); 0.2.0 adds `@tauler/agent` and `@tauler/mcp`.

Left, needing the maintainer: decide whether to publish the gateway image to a registry (GHCR).

Analytics left for later:

- DuckDB / DuckDB-WASM, once profiling shows in-memory joins are the bottleneck.
- Pushing `calculate` and `join` into SQL; aggregate push-down for MongoDB (`$group`).
- Expression functions for dates beyond year/month/day, and a formula editor with completion.

Report features left for later:

- **Visuals:** matrix row/column hierarchies and subtotals; highlight for time-axis points.
- **Editor polish:** multi-select, snapping guides, copy/paste between dashboards; joins across
  a file and a gateway dataset in Studio.

## Later phases (summary)

- **Agent interfaces, later:** OAuth and per-client identities and policies for MCP over HTTP,
  SSE streaming and change notifications, audit log rotation, MCP for several documents per
  server.

## Deliberately deferred

Power BI parity, DAX/Power Query, semantic modeling, CRDTs and editing without a server, marketplace,
multi-tenant cloud, Kubernetes-first deployment, custom chart/database engines, arbitrary code
execution in documents.

## Known limitations

- Transforms that are not pushed down run in memory (rename, aggregate and join through row
  objects); joins are in-memory hash joins
  capped at the engine row limit. Large datasets should be filtered or aggregated at the source.
- ECharts is 726 kB (247 kB gzip) covering every built-in chart type except maps; it is
  not split per chart type.
- Tables show at most 10,000 rows (200 by default); row heights are assumed equal when windowing.
- Gateway destinations (PostgreSQL/MongoDB hosts, REST base URLs, JSON/CSV `url`) come from the
  operator's config and are trusted; there is no DNS/IP allowlist against a config that points at
  internal hosts. Documents can only choose among configured connections and REST paths below the
  base URL.
- The gateway has no rate limiting or per-user concurrency cap yet; put it behind a proxy that
  provides them before exposing it publicly. PostgreSQL `int8`/`numeric` and MongoDB
  `Decimal128`/`Long` become JS numbers (precision loss beyond ~15 digits).
- PostgreSQL safety relies on READ ONLY transactions plus single-statement wrapping; connect as a
  role that can only `SELECT` (the example does). MongoDB has no read-only transaction: connect as
  a user with the `read` role.
- Studio keeps imported files in one browser (IndexedDB); a document exported from it needs the
  same files re-imported, or a host resolver for its `file:` refs, elsewhere.
- Bundle sizes: viewer example ~890 kB, Studio ~960 kB minified; no code splitting yet.
- E2E covers a few Chromium workflows; no cross-browser or touch-drag runs.
- Markdown text boxes support CommonMark only (no tables or other GitHub extensions) and never
  show images.
- Collaboration needs one server process per dashboard. Two people changing one setting: the later wins.
  `replace` and `beginEdit(...).cancel()` put back a whole document, over what others did.
- The MCP server edits one file per process. Over HTTP all clients share one bearer token, one
  policy and one undo history (`undo` reverts the latest change, whoever made it); there is no
  OAuth, no per-client identity and no audit log rotation.
- Variables are report-wide; there are no page-scoped filters or per-visual "edit interactions"
  overrides. A slicer whose own query uses its variable narrows its own choices; `filter` transforms do
  not. Variable values live in viewer state (or the host's, through
  `variables`/`onVariablesChange`), not in the document or the URL.
- MongoDB pipelines receive `null` for unset variables; write `$match` stages that tolerate it
  (e.g. `$expr` with `$or`), or use filter transforms, which are skipped when unset.
