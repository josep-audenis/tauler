# @tauler/data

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

### Patch Changes

- Updated dependencies [0fc0fdf]
  - @tauler/core@0.12.0

## 0.11.0

### Minor Changes

- a05e7c4: `bin` transform: groups a number into equal ranges, by how many or by width, with round limits and the empty
  ranges included. Histogram (`histogram`): one touching bar per range, counting rows or aggregating a measure.
  Rows without a number, and datasets cut at the row limit, are noted under it.

### Patch Changes

- Updated dependencies [b8f4bf7]
- Updated dependencies [507d891]
- Updated dependencies [bcccad5]
- Updated dependencies [929cb9a]
- Updated dependencies [a05e7c4]
- Updated dependencies [1ffd914]
- Updated dependencies [a373a0f]
- Updated dependencies [c0856b8]
- Updated dependencies [bf7f040]
- Updated dependencies [3c034f7]
- Updated dependencies [e1e2d04]
- Updated dependencies [746a59c]
- Updated dependencies [30118ce]
- Updated dependencies [b8bc5c3]
  - @tauler/core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [c707168]
  - @tauler/core@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [3b48aa5]
  - @tauler/core@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [2deacfb]
  - @tauler/core@0.8.0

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

## 0.6.0

### Minor Changes

- fc8dd52: Filter, sort, limit, select and calculate transforms work on columns instead of row objects
  (on 100,000 rows: filter 24 → 3 ms, sort 135 → 47 ms, calculate 95 → 37 ms). Filters and limits
  now keep each field's type as it was rather than re-inferring it from the remaining rows. Tables
  past 100 rows render only the rows in view.

### Patch Changes

- @tauler/core@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [37c6b22]
  - @tauler/core@0.5.0

## 0.4.0

### Minor Changes

- 5169284: `routeProviders` sends each dataset to the provider chosen for its source (e.g. files in the
  browser, databases through a gateway). The editor's data drawer gets a step-by-step transform
  builder (JSON editing stays), and the active dataset lists its fields to drag onto field wells.

### Patch Changes

- @tauler/core@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [ef4b461]
  - @tauler/core@0.3.0

## 0.2.0

### Patch Changes

- @tauler/core@0.2.0
