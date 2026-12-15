# Dashboard documents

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

Charts with a click interaction dim what is not selected; matrix row headers set the variable
when the click channel is `rows`.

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
