# @tauler/core

## 0.15.0

### Minor Changes

- f86e84b: Several people can edit one dashboard at once, with the new package **`@tauler/collab`**.
  - `createHub(dashboard)` on your server puts everyone's changes in order. `joinDashboard` gives each page a dashboard
    that follows it, for `<DashboardEditor>` or your own code. You bring the transport, the login and the storage.
  - Undo takes back only a person's own changes, and leaves alone what others have changed since.
  - After a lost connection, what was missed comes in and what was changed meanwhile goes out.
  - `<DashboardEditor>` outlines what the others have selected, with their names (`peers`), and tells you what is selected
    (`onSelectionChange`).

  In `@tauler/core`, `newId` chooses the ids of what is added without one: an option of `createDashboard` and
  `openDashboard`, and a function of every dashboard. It is a new required member of `Dashboard`, which matters only if
  you implement that interface yourself.

## 0.14.0

### Minor Changes

- 4ffdd81: Agents can see the dashboard. `view_dashboard` returns a picture of a page, or of one visual at the size it has there,
  as a viewer sees it, filtered and in either theme if asked.
  - Turn it on in the MCP server with `--browser <path>` of an installed Chrome, Edge or Chromium, next to the new
    package **`@tauler/picture`**. Nothing is searched for or downloaded.
  - In an assistant of your own, pass `picture` to `openAgentSession`, and show the model the `image` of a tool's answer.
  - Denying `preview_dataset` in a policy denies it too.

  `datasetRuns`, `widgetDataKey` and `currentVariables` are now in `@tauler/core`, for hosts that run a report's data
  themselves; `@tauler/react` still exports the last two.

## 0.13.1

No changes in this release.

## 0.13.0

### Minor Changes

- 8d8e5f1: What a product that embeds Tauler asked for:
  - **Group on the visual.** A channel takes a `timeUnit` (year, quarter, month, week, day) for dates and an
    `aggregate` for measures, so one dataset feeds charts with different groups. The editor has a select for each.
  - **Click ranges.** `interactions.click.endVariable` gets the end of what is clicked: a click on "2026-Q2" sets its
    first and last day.
  - **Cross-filter in one step.** `crossFilterCommands`, and "Filter other visuals" in the editor. Fields match by
    `fieldInfo.origin` when datasets name them differently.
  - **Filters.** `between`, `isEmpty` and `notEmpty`, and `null` in lists, also in PostgreSQL and MongoDB.
  - **Relative defaults.** A date variable's `default` can be the start or end of a period such as `last-month`.
  - **Field formats.** `fieldInfo.format` applies wherever a visual has no format of its own.
  - **Slicers** offer every value even when their own variable filters their dataset, and rows without a value can
    be picked when the variable is a list.
  - **Table pages** with `pageSize`.
  - **`createAutosave`** in `@tauler/react/editor`: one save at a time, on top of a version, with its state.
  - **`canEditWidgets`** permission, so people can be allowed to arrange a report but not change its visuals.
  - **Adapters** take schemas of any library with the Standard Schema interface, and a `queryGuide` for agents.
    `starterDocument` makes a document from what a source contains.

  Filters on MongoDB dates also match when the value is ISO text. In the editor, a new filter step starts as "is
  not empty" instead of "has a value".

  Older versions, including a gateway that is not updated, reject documents that use any of these.
- 9d81889: - A dashboard's `id` may start with a digit, so any UUID works. Ids of sources, datasets, widgets,
  pages and variables still start with a letter.
  - `date_trunc` also takes `'week'` (from Monday) and `'day'`.
  - Dataset `fieldInfo` takes a `label` per field. The editor shows it instead of the field's name and
    gives it to the visuals the field is used in.

  Older versions, including a gateway that is not updated, reject documents that use any of these.

## 0.12.0

### Minor Changes

- 0fc0fdf: Let agents do what a person does in the editor and Studio, in fewer calls.
  - New tools: `check_dashboard` (what a viewer would see go wrong), `list_connections` and
    `replace_document`. `tauler-mcp --data <folder>` offers CSV and JSON files as connections, and
    `--create` starts a new dashboard. Policies that deny `execute` or `preview_dataset`, or restrict
    commands, also keep out the new tools that could stand in for them.
  - `list_widget_types` and `list_commands` answer with TypeScript types, small enough for every
    client to read; pass `types` for JSON Schema. `execute`, `undo` and `redo` answer with what
    changed, and a dry run with that instead of the whole document.
  - `session.instructions` tells a model how to work with the tools.
  - Core: widget definitions say whether they are `clickable`, which the editor now uses, so custom
    visuals can offer click filters; `describeCommands` says what a merge patch may hold.
  - Data: `createHttpProvider` can list the gateway's connections.

## 0.11.0

### Minor Changes

- b8f4bf7: Box plot (`box-plot`): median, quartiles, whiskers and outliers per category, worked out from the rows. Many
  outliers are drawn as few dots, and a note says when the row limit cut the data.
- 507d891: Candlestick chart (`candlestick-chart`): opening, highest, lowest and closing price per period. Rises
  are hollow and falls filled; when there are too many for the width they are drawn alike and a note says
  so. Rows without a date or a complete set of prices are counted under it.
- bcccad5: Funnel chart (`funnel-chart`): the stages of a process in data order, each labelled with its value
  and the percentage kept from the stage before it. Pie slices now follow the data's order even when a
  category's first value is empty.
- 929cb9a: Heatmap (`heatmap`): a grid of two categories coloured by an aggregated measure, with a colour scale,
  its legend and optional values in the cells; a click sets a variable from the row or the column. The
  editor's click settings no longer offer a chart's measures, which a click cannot pick.
- a05e7c4: `bin` transform: groups a number into equal ranges, by how many or by width, with round limits and the empty
  ranges included. Histogram (`histogram`): one touching bar per range, counting rows or aggregating a measure.
  Rows without a number, and datasets cut at the row limit, are noted under it.
- 1ffd914: Charts with tens of thousands of categories draw in a fraction of a second instead of several. Pie, funnel, waterfall, box plot, treemap,
  sunburst and radar charts draw at most 1000 parts, and line, area, bar and scatter charts at most 1000 series,
  and pin maps the pins of 1000 groups; a note under the chart says so. The option builders have the same limits,
  without the note. Pies, waterfalls, treemaps and sunbursts draw the others as one, "500 more". A bar chart with the
  same ID column as category and as series is still slow. Formatting numbers is faster everywhere.

  Treemaps now count what they leave out under the chart, as sunbursts do. A box plot with its axis limits the
  wrong way round keeps its outliers. A measure of a `bin` transform called `<field>_from` or `<field>_to`
  silently replaced that limit and is now an error, `MEASURE_NAME_TAKEN`.
- a373a0f: Pin map (`pin-map`): one circle per row at its latitude and longitude, with optional label, colour and
  size, and click to filter. Rows with missing or impossible coordinates are counted under the map.
- c0856b8: Radar chart (`radar-chart`): one shape per series across three to eight measures, each on its own axis
  or all on one maximum; a click on a shape sets a variable from its series.
- bf7f040: Region map (`region-map`): countries of the world coloured by an aggregated measure, matched by ISO code
  or English name, with a colour legend, unmatched values listed and click to filter. Borders come from
  Natural Earth and load only with the first map; `mapRenderers()` adds other maps or replaces it.
- 3c034f7: Sankey diagram (`sankey`): how an amount flows between places, in one or more steps. A message names the loop
  when flows go in a circle, and what is not drawn is counted.
- e1e2d04: Sunburst (`sunburst`): parts of a total as rings, one per level of categories. It takes up to four levels, and
  so does the treemap now, with the new channels `detail2` and `detail3`. Existing treemaps stay as they are.
- 746a59c: Timeline (`timeline`): one bar per row from a start to an end date (Gantt), with an optional colour
  group, a line for today, open-ended bars and click to filter. Rows with missing, unreadable or
  reversed dates are counted under it. Long lists render only the rows in view and work from the keyboard.
- 30118ce: Treemap (`treemap`): a measure split by one or two levels of categories, drawn as rectangles; a click
  sets a variable from either level.
- b8bc5c3: Waterfall chart (`waterfall-chart`): rises and falls in the order of the data, each from where the last one
  ended, with an optional total at the end. Rises are hollow, falls filled and the total striped.

## 0.10.0

### Minor Changes

- c707168: Date-range slicer presets now include last month, last quarter, last year, this quarter, and the
  next 30 and 90 days. The preset that was labelled "This month" is now "Month to date", which is
  what it selects.

## 0.9.0

### Minor Changes

- 3b48aa5: KPI comparison with the previous period (same days so far) and a target, coloured by "higher is
  better"; a `compact` number format option for any style (e.g. `$1.2B`) and a `date` style;
  per-column table formats (`columnFormats`); a `description` on every widget; `autoTitle()`, which
  the editor uses for new visuals and keeps in step with their fields until a title is typed;
  dataset `fieldInfo` for field groups and hints in the editor; `beginEdit()` for Cancel in an edit
  mode; and dragging visuals from the palette onto the canvas.

## 0.8.0

### Minor Changes

- 2deacfb: Report-wide value labels (`theme.labels`) for empty and true/false values in tables, matrices,
  charts and slicers; slicer row counts (`showCounts`); relative date presets for date-range
  slicers (`presets`); and a `number-range` slicer style that sets a minimum and a maximum
  variable.

  Fixed: setting two report variables in one event (a range's start and end) kept only the last.

## 0.7.0

### Minor Changes

- aa28cfb: New `countDistinct` aggregate (pushed down to PostgreSQL), `date_trunc()` and `quarter()`
  expression functions for grouping by year, quarter or month, a `top` transform that keeps the top
  N rows and merges the rest into "Other", and a case-insensitive `contains` operator for filters
  and colour rules (which now also match text with `eq`). The editor's step builder and options form
  support them.

## 0.6.0

No changes in this release.

## 0.5.0

### Minor Changes

- 37c6b22: Text boxes render Markdown (CommonMark) with `"markdown": true`. Output is built as React
  elements, never HTML: raw HTML shows as text, links must be http(s) or mailto, and images show
  their alt text. The parser loads on first use.

## 0.4.0

No changes in this release.

## 0.3.0

### Minor Changes

- ef4b461: New visuals: `area-chart`, `combo-chart` (columns and a line, optional second axis) and `matrix`
  (pivot with totals and a colour scale). Slicers get `style: "date-range"`, setting a start and an
  end date variable. Charts with a click interaction dim what is not selected.

## 0.2.0

No changes in this release.
