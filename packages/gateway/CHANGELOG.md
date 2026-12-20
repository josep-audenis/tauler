# @tauler/gateway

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
