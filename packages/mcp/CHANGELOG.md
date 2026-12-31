# @tauler/mcp

## 0.15.0

### Patch Changes

- Updated dependencies [f86e84b]
  - @tauler/core@0.15.0
  - @tauler/agent@0.15.0
  - @tauler/data@0.15.0
  - @tauler/gateway@0.15.0
  - @tauler/picture@0.15.0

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

### Patch Changes

- Updated dependencies [4ffdd81]
- Updated dependencies [4ffdd81]
  - @tauler/agent@0.14.0
  - @tauler/data@0.14.0
  - @tauler/picture@0.14.0
  - @tauler/core@0.14.0
  - @tauler/gateway@0.14.0

## 0.13.1

### Patch Changes

- Updated dependencies [e2f4e40]
  - @tauler/data@0.13.1
  - @tauler/agent@0.13.1
  - @tauler/core@0.13.1
  - @tauler/gateway@0.13.1

## 0.13.0

### Patch Changes

- Updated dependencies [317ccc7]
- Updated dependencies [8d8e5f1]
- Updated dependencies [9d81889]
  - @tauler/gateway@0.13.0
  - @tauler/core@0.13.0
  - @tauler/data@0.13.0
  - @tauler/agent@0.13.0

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

- ae9608c: `tauler-mcp --data` refuses the gateway config's folder when it is named by a network path too.
  `check_dashboard` accepts empty optional fields, and numbers stored as text where they draw (scatter
  charts and time axes). It reports a timeline without a usable start date, and the first or last value
  of a text field in visuals that only draw numbers, such as a gauge.
- Updated dependencies [0fc0fdf]
- Updated dependencies [ae9608c]
  - @tauler/agent@0.12.0
  - @tauler/core@0.12.0
  - @tauler/data@0.12.0
  - @tauler/gateway@0.12.0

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
  - @tauler/agent@0.11.0
  - @tauler/gateway@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [c707168]
  - @tauler/core@0.10.0
  - @tauler/agent@0.10.0
  - @tauler/data@0.10.0
  - @tauler/gateway@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [3b48aa5]
  - @tauler/core@0.9.0
  - @tauler/agent@0.9.0
  - @tauler/data@0.9.0
  - @tauler/gateway@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [2deacfb]
  - @tauler/core@0.8.0
  - @tauler/agent@0.8.0
  - @tauler/data@0.8.0
  - @tauler/gateway@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [aa28cfb]
  - @tauler/core@0.7.0
  - @tauler/data@0.7.0
  - @tauler/agent@0.7.0
  - @tauler/gateway@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [fc8dd52]
  - @tauler/data@0.6.0
  - @tauler/agent@0.6.0
  - @tauler/gateway@0.6.0
  - @tauler/core@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [37c6b22]
  - @tauler/core@0.5.0
  - @tauler/agent@0.5.0
  - @tauler/data@0.5.0
  - @tauler/gateway@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [5169284]
  - @tauler/data@0.4.0
  - @tauler/agent@0.4.0
  - @tauler/gateway@0.4.0
  - @tauler/core@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [ef4b461]
  - @tauler/core@0.3.0
  - @tauler/agent@0.3.0
  - @tauler/data@0.3.0
  - @tauler/gateway@0.3.0

## 0.2.0

### Minor Changes

- 4274eb6: New `@tauler/agent` (platform-free agent tools: JSON Schemas, checked arguments, permission
  policies, audit entries, prompts) and `@tauler/mcp` (the MCP server, `tauler-mcp`, with a
  hand-written protocol and no third-party runtime dependencies). `@tauler/cli` uses them and no
  longer depends on the MCP SDK or the gateway (`query --config` needs `@tauler/gateway`
  installed). `@tauler/gateway` loads the PostgreSQL and MongoDB adapters on demand: they are
  optional peers now, install the ones your connections use.

### Patch Changes

- Updated dependencies [4274eb6]
  - @tauler/agent@0.2.0
  - @tauler/gateway@0.2.0
  - @tauler/core@0.2.0
  - @tauler/data@0.2.0
