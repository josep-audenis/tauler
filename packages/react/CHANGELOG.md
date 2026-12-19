# @tauler/react

## 0.10.0

### Minor Changes

- c707168: Date-range slicer presets now include last month, last quarter, last year, this quarter, and the
  next 30 and 90 days. The preset that was labelled "This month" is now "Month to date", which is
  what it selects.

### Patch Changes

- Updated dependencies [c707168]
  - @tauler/core@0.10.0
  - @tauler/data@0.10.0

## 0.9.0

### Minor Changes

- 3b48aa5: KPI comparison with the previous period (same days so far) and a target, coloured by "higher is
  better"; a `compact` number format option for any style (e.g. `$1.2B`) and a `date` style;
  per-column table formats (`columnFormats`); a `description` on every widget; `autoTitle()`, which
  the editor uses for new visuals and keeps in step with their fields until a title is typed;
  dataset `fieldInfo` for field groups and hints in the editor; `beginEdit()` for Cancel in an edit
  mode; and dragging visuals from the palette onto the canvas.

### Patch Changes

- Updated dependencies [3b48aa5]
  - @tauler/core@0.9.0
  - @tauler/data@0.9.0

## 0.8.0

### Minor Changes

- 2deacfb: Report-wide value labels (`theme.labels`) for empty and true/false values in tables, matrices,
  charts and slicers; slicer row counts (`showCounts`); relative date presets for date-range
  slicers (`presets`); and a `number-range` slicer style that sets a minimum and a maximum
  variable.

  Fixed: setting two report variables in one event (a range's start and end) kept only the last.

### Patch Changes

- Updated dependencies [2deacfb]
  - @tauler/core@0.8.0
  - @tauler/data@0.8.0

## 0.7.0

### Minor Changes

- aa28cfb: New `countDistinct` aggregate (pushed down to PostgreSQL), `date_trunc()` and `quarter()`
  expression functions for grouping by year, quarter or month, a `top` transform that keeps the top
  N rows and merges the rest into "Other", and a case-insensitive `contains` operator for filters
  and colour rules (which now also match text with `eq`). The editor's step builder and options form
  support them.

### Patch Changes

- Updated dependencies [aa28cfb]
  - @tauler/core@0.7.0
  - @tauler/data@0.7.0

## 0.6.0

### Minor Changes

- fc8dd52: Filter, sort, limit, select and calculate transforms work on columns instead of row objects
  (on 100,000 rows: filter 24 → 3 ms, sort 135 → 47 ms, calculate 95 → 37 ms). Filters and limits
  now keep each field's type as it was rather than re-inferring it from the remaining rows. Tables
  past 100 rows render only the rows in view.

### Patch Changes

- Updated dependencies [fc8dd52]
  - @tauler/data@0.6.0
  - @tauler/core@0.6.0

## 0.5.0

### Minor Changes

- 37c6b22: Text boxes render Markdown (CommonMark) with `"markdown": true`. Output is built as React
  elements, never HTML: raw HTML shows as text, links must be http(s) or mailto, and images show
  their alt text. The parser loads on first use.

### Patch Changes

- Updated dependencies [37c6b22]
  - @tauler/core@0.5.0
  - @tauler/data@0.5.0

## 0.4.0

### Minor Changes

- 5169284: `routeProviders` sends each dataset to the provider chosen for its source (e.g. files in the
  browser, databases through a gateway). The editor's data drawer gets a step-by-step transform
  builder (JSON editing stays), and the active dataset lists its fields to drag onto field wells.

### Patch Changes

- Updated dependencies [5169284]
  - @tauler/data@0.4.0
  - @tauler/core@0.4.0

## 0.3.0

### Minor Changes

- ef4b461: New visuals: `area-chart`, `combo-chart` (columns and a line, optional second axis) and `matrix`
  (pivot with totals and a colour scale). Slicers get `style: "date-range"`, setting a start and an
  end date variable. Charts with a click interaction dim what is not selected.

### Patch Changes

- Updated dependencies [ef4b461]
  - @tauler/core@0.3.0
  - @tauler/data@0.3.0

## 0.2.0

### Patch Changes

- acbeccf: Load ECharts on demand with the first chart, so pages without charts never download it and the
  initial bundle shrinks (968 → 394 kB minified in the basic example).
- @tauler/core@0.2.0
  - @tauler/data@0.2.0
