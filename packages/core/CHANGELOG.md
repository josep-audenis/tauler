# @tauler/core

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
