# @tauler/data

## 0.15.0

### Patch Changes

- Updated dependencies [f86e84b]
  - @tauler/core@0.15.0

## 0.14.0

### Minor Changes

- 4ffdd81: Agents can read the numbers a dashboard shows. `read_dashboard` gives, for each visual of a page, the values it draws: a
  KPI with the period before and its target, every bar, slice and cell, the ranges of a histogram, the quartiles of a
  box plot, and the totals a matrix or a waterfall adds. It needs no browser, takes the same `page`, `widget` and
  `variables` as `view_dashboard`, and says why a visual shows nothing. Denying `preview_dataset` in a policy denies it.

  `visualValues` in `@tauler/data` does the same for one widget in your own code. `groupRows` and `periodWindows` moved
  there; `@tauler/react` still exports both.

### Patch Changes

- Updated dependencies [4ffdd81]
  - @tauler/core@0.14.0

## 0.13.1

### Patch Changes

- e2f4e40: `defineAdapter` accepts Zod 3 object schemas without a type error. They already worked when run.
- @tauler/core@0.13.1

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

### Patch Changes

- Updated dependencies [8d8e5f1]
- Updated dependencies [9d81889]
  - @tauler/core@0.13.0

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
