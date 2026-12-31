# @tauler/gateway

## 0.15.0

### Patch Changes

- Updated dependencies [f86e84b]
  - @tauler/core@0.15.0
  - @tauler/data@0.15.0
  - @tauler/mongodb@0.15.0
  - @tauler/postgres@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [4ffdd81]
- Updated dependencies [4ffdd81]
  - @tauler/data@0.14.0
  - @tauler/core@0.14.0
  - @tauler/mongodb@0.14.0
  - @tauler/postgres@0.14.0

## 0.13.1

### Patch Changes

- Updated dependencies [e2f4e40]
  - @tauler/data@0.13.1
  - @tauler/mongodb@0.13.1
  - @tauler/postgres@0.13.1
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

- 317ccc7: - Update fastify to 5.12.10.
- Updated dependencies [8d8e5f1]
- Updated dependencies [9d81889]
  - @tauler/core@0.13.0
  - @tauler/data@0.13.0
  - @tauler/postgres@0.13.0
  - @tauler/mongodb@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [0fc0fdf]
  - @tauler/core@0.12.0
  - @tauler/data@0.12.0
  - @tauler/mongodb@0.12.0
  - @tauler/postgres@0.12.0

## 0.11.0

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
  - @tauler/data@0.11.0
  - @tauler/mongodb@0.11.0
  - @tauler/postgres@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [c707168]
  - @tauler/core@0.10.0
  - @tauler/data@0.10.0
  - @tauler/mongodb@0.10.0
  - @tauler/postgres@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [3b48aa5]
  - @tauler/core@0.9.0
  - @tauler/data@0.9.0
  - @tauler/mongodb@0.9.0
  - @tauler/postgres@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [2deacfb]
  - @tauler/core@0.8.0
  - @tauler/data@0.8.0
  - @tauler/mongodb@0.8.0
  - @tauler/postgres@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [aa28cfb]
  - @tauler/core@0.7.0
  - @tauler/data@0.7.0
  - @tauler/postgres@0.7.0
  - @tauler/mongodb@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [fc8dd52]
  - @tauler/data@0.6.0
  - @tauler/mongodb@0.6.0
  - @tauler/postgres@0.6.0
  - @tauler/core@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [37c6b22]
  - @tauler/core@0.5.0
  - @tauler/data@0.5.0
  - @tauler/mongodb@0.5.0
  - @tauler/postgres@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [5169284]
  - @tauler/data@0.4.0
  - @tauler/mongodb@0.4.0
  - @tauler/postgres@0.4.0
  - @tauler/core@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [ef4b461]
  - @tauler/core@0.3.0
  - @tauler/data@0.3.0
  - @tauler/mongodb@0.3.0
  - @tauler/postgres@0.3.0

## 0.2.0

### Minor Changes

- 4274eb6: New `@tauler/agent` (platform-free agent tools: JSON Schemas, checked arguments, permission
  policies, audit entries, prompts) and `@tauler/mcp` (the MCP server, `tauler-mcp`, with a
  hand-written protocol and no third-party runtime dependencies). `@tauler/cli` uses them and no
  longer depends on the MCP SDK or the gateway (`query --config` needs `@tauler/gateway`
  installed). `@tauler/gateway` loads the PostgreSQL and MongoDB adapters on demand: they are
  optional peers now, install the ones your connections use.

### Patch Changes

- @tauler/core@0.2.0
  - @tauler/data@0.2.0
  - @tauler/mongodb@0.2.0
  - @tauler/postgres@0.2.0
