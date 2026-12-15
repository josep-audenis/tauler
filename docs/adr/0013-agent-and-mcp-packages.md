# ADR-0013: `@tauler/agent` and `@tauler/mcp`; optional database adapters

Status: Accepted (2026-12-15)

## Context

Before the first npm release, a dependency review found that installing `@tauler/cli` brought
159 third-party packages: the MCP SDK (express, hono, jose, cors, ajv, eventsource, pkce,
cross-spawn…, mostly HTTP and OAuth machinery Tauler does not use) and the whole gateway with
Fastify and both database drivers, even for `tauler validate`. The gateway itself always
installed both the PostgreSQL and the MongoDB drivers. The agent tools were defined inside the
CLI against the SDK's server class, so nothing else (an in-app assistant, a worker) could use
them. Foli, a sibling project, had already split the same concerns: `@folijs/agent` (platform-free
tools) and `@folijs/mcp` (a hand-written protocol, the SDK's client as the test; its ADR-0009).

Changing package boundaries is cheap now and breaking after the first publish.

## Decision

- **`@tauler/agent`** (new, platform-free: no DOM, no Node built-ins): `openAgentSession(dashboard,
  options)` returns the tools (name, description, JSON Schema generated from the Zod schema that
  checks the arguments, MCP-style annotations, `call`), the authoring prompts, and a queued
  `read`. It holds what ADR-0012 put in the MCP server: one call at a time, the command policy
  (`parsePolicy`, `permits`), undo/redo held to it, audit entries, read-only mode. The host
  supplies `save`, `beforeCall` (e.g. take in outside file edits), a `DatasetProvider` and an
  audit sink. `inspectDashboard`, `previewDataset` and `SCHEMAS` moved here.
- **`@tauler/mcp`** (new, Node only): the protocol, written here: JSON-RPC 2.0 with `initialize`
  (versions 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05), `ping`, `tools/*`, `resources/*`,
  `prompts/*`; notifications are not answered, unknown methods are `-32601`, errors for messages
  without a usable id carry no `id`, batches are refused. Transports: stdio (one message per
  line, in order, 8 MB line limit) and the stateless HTTP endpoint of ADR-0012 (same guards; a
  POST carries one message, notifications get 202). The document file host (re-read before
  each call, atomic saves), `connectData`, `loadPolicy`, `auditToFile`, and the `tauler-mcp`
  binary. **No third-party runtime dependency**; the SDK is a devDependency whose client drives
  every test, over the stdio framing (each line the server writes is parsed by the SDK's own
  message schema) and over HTTP. Reverse this (take the SDK) if a client that matters fails on
  the protocol, or when OAuth or streaming is needed.
- **`@tauler/cli`** keeps `validate`, `inspect`, `apply`, `schema`, `query`; `tauler mcp …` runs
  `@tauler/mcp` with the same arguments.
- **Database adapters are optional peers of the gateway**, loaded with `import()` only when a
  connection names `postgres` or `mongodb` (`loadAdapters`); a missing package is a startup error
  that names the package to install. The built-in REST, JSON and CSV adapters need nothing. The
  gateway is likewise an optional peer of `@tauler/mcp`, needed only for `--config` (an
  in-process gateway); `--gateway <url>` needs only `@tauler/data`'s HTTP client.
- The Docker image installs a private workspace package, `apps/gateway-image`, that depends on
  the gateway and both adapters.

## Consequences

- Third-party packages installed (transitively): `@tauler/cli` and `@tauler/mcp` 159 → 1 (zod);
  `@tauler/gateway` 74 → 49, plus the driver of each database adapter installed.
- About 300 lines of protocol code are Tauler's to maintain; new protocol versions are added when
  the SDK's client in the tests asks for them.
- Users install database adapters next to the gateway (`npm install @tauler/gateway
  @tauler/postgres`); a global install of the gateway alone cannot reach adapters installed
  elsewhere.
- No new third-party runtime dependency is added without a decision record (AGENTS.md).
