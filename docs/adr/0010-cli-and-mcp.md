# ADR-0010: CLI and MCP server are thin wrappers; data goes through a gateway

Status: Accepted (2026-12-14)

## Context

Agents and scripts need to read, validate and change dashboards, and to look at data while
building them. The engines already provide validated commands (atomic, revision-checked,
undoable, dry-runnable) and a data protocol with a hardened server (ADR-0008).

## Decision

- One package, `@tauler/cli`, with the `tauler` binary: `validate`, `inspect`, `apply`, `schema`,
  `query` and `mcp`. Every change is a `dashboard.transaction`; the CLI adds no mutation logic.
- **Machine-readable by default for agents:** `--json` on every command; stable exit codes (0 ok,
  1 invalid document or change, 2 usage or I/O, 3 query failed). Discovery is generated from the
  schemas the engine validates with: `tauler schema commands` (new `describeCommands` in core),
  `widgets`, `document`, `theme`.
- **Concurrency on files:** `inspect` reports a sha256 of the file; `apply --expected-hash` refuses
  if it changed. Files are written atomically (temp file + rename).
- **MCP server** (`tauler mcp <file>`, stdio, official `@modelcontextprotocol/sdk`): tools
  `inspect_document`, `get_document`, `list_widget_types`, `list_commands`, `execute` (commands,
  `dryRun`, `expectedRevision`), `undo`, `redo`, and with data access `preview_dataset` and
  `describe_source`. Calls are serialized. Before each call the server re-reads the file and
  takes an outside edit in as one undoable `replace`, so the revision moves and a stale client
  gets `REVISION_CONFLICT` instead of overwriting it. `--read-only` allows dry runs only. Every
  change attempt is audited as a JSON line on stderr (tool, command types, result, revision).
- **Data only through a gateway:** `--gateway <url>` (token from `TAULER_GATEWAY_TOKEN`, never a
  flag, so it stays out of process lists) or `--config <gateway.json>`, which starts the same
  gateway in-process on an ephemeral loopback port behind a random bearer token. Connection
  pinning, read-only queries, row and time limits and error redaction are therefore the gateway's,
  not reimplemented. Previews return at most 1000 rows.

## Consequences

- Agent access has the same guarantees as browser access; credentials never reach tool output.
- The SDK brings its own dependency tree (HTTP server libraries included) into `@tauler/cli` only;
  core, data and the browser packages are unaffected.
- No HTTP/SSE MCP transport, no per-tool permission policy beyond `--read-only`, and no
  persistent audit store yet. (Added by [ADR-0012](0012-agent-interfaces.md).)
