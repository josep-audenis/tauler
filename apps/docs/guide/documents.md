# Dashboard *documents*

A dashboard is one JSON object, versioned by an integer `schemaVersion` (currently `1`):

```json
{
  "schemaVersion": 1,
  "id": "sales-overview",
  "metadata": { "title": "Sales overview" },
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
  }
}
```

- **Maps keyed by id**, so JSON Pointers such as `/widgets/regions/encoding/y/field` stay stable.
- **Strict objects:** unknown keys are errors, so a typo fails loudly.
- **No secrets, no URLs:** a source names an adapter and a `connectionRef`; the host resolves it.
- **Portable visuals:** widgets use Vega-Lite-style encodings, never chart-library options.
- **Reports:** optional `pages`, `variables` (`{ "$var": "id" }` placeholders, bound as typed
  values, never as query text) and click interactions for cross-filtering.

Widget types: line, area, bar, line-and-column (combo), scatter, pie/doughnut, KPI, gauge,
table, matrix (pivot), text and slicer. Each has a JSON Schema for its options;
`describeWidget()` returns it for editors and agents.

A **text** box shows plain text, or Markdown (CommonMark) with `"markdown": true`:

```json
{ "type": "text", "options": { "content": "## Notes\n\nFigures **exclude** VAT.", "markdown": true } }
```

Markdown never becomes HTML: raw HTML shows as text, links open in a new tab and must be
`http(s)` or `mailto` (others show as plain text), and images show their alt text instead of
loading. Tables, task lists and strikethrough (GitHub extensions) are not supported.

A **date range** is a slicer with `style: "date-range"` that sets two `date` variables, one for
the start (`variable`) and one for the end (`endVariable`). Datasets filter on them like any other
variable, and an empty date skips its filter:

```json
"transforms": [
  { "type": "filter", "field": "day", "operator": "gte", "value": { "$var": "from" } },
  { "type": "filter", "field": "day", "operator": "lte", "value": { "$var": "to" } }
]
```

Dates compare as text, so the end is inclusive for date fields; for timestamps, filter on a
calculated date field.

With `"presets": true` the date range also offers relative periods: last 7 and 30 days;
month, quarter and year to date; last 12 months; last month, quarter and year; this quarter; and
next 30 and 90 days. "Last" and "next" days include today. Each sets both dates from today's
date when it is picked, in the viewer's time zone; the dates do not move on their own later.

A **number range** (`style: "number-range"`) works the same way with two `number` variables and
`gte` / `lte` filters. Its inputs apply on Enter or when they lose focus. With a field, they show
the field's lowest and highest values as hints.

A list, buttons or dropdown slicer with `"showCounts": true` shows how many rows of its dataset
have each value, e.g. "North (12)". Point it at a dataset that is not filtered by its own
variable, or the counts shrink to the selection. Slicers do not list empty values.

**Value labels.** `theme.labels` sets how empty and true/false values read, everywhere text is
shown: table cells, matrix headers, chart categories and series, slicers. The defaults are `—` for
empty table cells, `(Blank)` elsewhere, and `true` / `false`:

```json
"theme": { "mode": "light", "labels": { "empty": "(No owner)", "true": "Yes", "false": "No" } }
```

Labels change only the text: clicks and slicers still set the raw value (`true`, not `"Yes"`).

**KPI comparison.** Give a KPI a `date` field and a comparison period. It then shows this month,
quarter or year so far and the change from the same days of the previous one, e.g. "▲ 12.5% vs
last quarter". A `target` adds a line comparing the value with it. `higherIsBetter` (default
`true`) picks whether a rise is coloured as good or bad. Periods use the viewer's local calendar.

```json
{
  "type": "kpi",
  "encoding": { "value": { "field": "contract_id" }, "date": { "field": "signed" } },
  "options": { "aggregate": "countDistinct", "comparison": { "period": "quarter", "target": 120 } }
}
```

**Number formats.** `"compact": true` shortens large numbers in any style, so
`{ "style": "currency", "currency": "USD", "compact": true }` shows `$1.2B`. `"style": "date"`
shows date values in the reader's locale. Tables take a format per column in `columnFormats`,
which overrides `numberFormat` for that column:

```json
"options": { "columnFormats": { "value": { "style": "currency", "currency": "EUR" }, "signed": { "style": "date" } } }
```

Any widget can have a `description`, shown under its title.

Charts with a click interaction dim what is not selected; matrix row headers set the variable
when the click channel is `rows`.

### Exploring a dashboard

Hover over a chart to inspect values. Select a legend entry to hide or restore a series.
In the viewer, use **Expand** to inspect a chart, gauge, table or matrix at a larger size.
Selections still filter the report. Press **Escape** to return. Motion follows your system
preferences.

Bind a KPI's `date` field to see its trend alongside the value. Move across the line or
use the arrow keys to inspect dates. Tauler groups matching dates using the KPI's own
aggregation and switches to months or years for long histories. Trends need at least two
numeric points and enough space beside a left- or right-aligned value.

Select a table heading to sort ascending, descending, then return to source order.
Sorting applies to all loaded rows before the display limit. It stays local to that view
and leaves the dataset and exported JSON unchanged.

## Commands

Every change is a command. Commands validate their payload and the resulting document, run
atomically in transactions, can be undone, and can be checked against an expected revision:

```ts
const result = dashboard.transaction(
  [{ type: "widget.update", payload: { id: "regions", changes: { title: "By region" } } }],
  { expectedRevision: 12, dryRun: true },
);
```

There are 24 built-in commands (sources, datasets, widgets, layout, pages, variables, theme,
metadata). `describeCommands()` returns each payload as JSON Schema; `tauler schema commands`
prints them.

Failures are structured issues with a `code`, a JSON Pointer `path` and `details`:

```json
{
  "code": "INVALID_FIELD_REFERENCE",
  "path": "/widgets/revenue/encoding/y/field",
  "message": "Field \"revnue\" does not exist.",
  "details": { "availableFields": ["month", "revenue"] }
}
```
