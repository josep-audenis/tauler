# ADR-0012: MCP over HTTP, permission policies, audit log, resources and prompts

Status: Accepted (2026-12-15)

## Context

ADR-0010 shipped the MCP server over stdio with one permission switch (`--read-only`) and an
audit trail on stderr. Agents that do not run on the same machine as the file need a network
transport; operators need to give an agent less than full editing power (a layout assistant that
must not touch sources), and a record that survives the process. Clients that support MCP
resources and prompts can use the schemas and authoring workflows without extra tool calls.

## Decision

- **One document host, many protocol servers.** `createMcpServerFactory` loads the file once and
  returns a factory of `McpServer`s that share the document, its undo history and one serialized
  call queue. stdio uses one; HTTP makes one per request.
- **Streamable HTTP** (`tauler mcp <file> --http`, `serveHttp`): stateless (no session ids), JSON
  responses, `POST /mcp` only. Guards, checked before the SDK sees the request:
  - bearer token from `TAULER_MCP_TOKEN` (compared as sha256 digests in constant time);
    mandatory unless listening on loopback, mirroring the gateway's `auth: "none"` rule;
  - on loopback, the Host header must name this server (DNS rebinding);
  - any request with an Origin header is refused: browsers are not clients of this server, so
    no CORS surface exists;
  - 1 MiB body limit; other paths 404, other methods 405.
- **Permission policy** (`--policy policy.json`, `McpPolicySchema`):
  `{ readOnly?, tools?: { allow?, deny? }, commands?: { allow?, deny? } }`, patterns are names,
  `prefix.*` or `*`, deny wins. Tools that are not permitted are not registered (an agent cannot
  call or even see them); command types are checked in `execute` before validation, dry runs
  included (`COMMAND_NOT_ALLOWED` with the JSON Pointer of the offending command). Policies that
  name unknown tools or command types are rejected at startup, so a typo cannot leave something
  allowed. **Undo/redo follow the policy too:** the server mirrors the history with the command
  types of each step; a step containing a refused type, or an edit made outside the server
  (opaque: it could be anything), cannot be undone or redone under a command policy.
- **Audit log** (`--audit-log file.jsonl`, `auditToFile`): every change attempt, refusal and dry
  run as one JSON line, appended synchronously (in order) to an owner-only file; a `start` entry
  records file, transport, read-only mode and policy path. Entries carry command types, result,
  revision and error codes, never payloads or data, plus `transport` and the client address for
  HTTP. Default remains stderr.
- **Resources:** `tauler://document` (only when `get_document` is permitted) and
  `tauler://schema/{document,commands,widgets,theme}` (same as `tauler schema`).
- **Prompts:** `build_dashboard(goal)` (only when changes are allowed) and `review_dashboard`,
  step-by-step workflows (inspect, discover, preview, dry run, apply with `expectedRevision`)
  that name the data tools only when they are offered.

## Consequences

- An agent's power is configured by the operator in a file next to the gateway config, not by
  the agent; the server tells it what it may do by what it lists.
- All HTTP clients share one undo history: `undo` reverts the latest change, whoever made it.
- No OAuth, no per-client policies or identities beyond the shared token, no SSE streaming or
  server-initiated messages (stateless JSON only), no rotation of the audit file. A deployment
  that needs those puts the server behind a proxy.
