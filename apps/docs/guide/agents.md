# CLI and MCP for *agents*

Three packages, from the inside out: `@tauler/agent` holds the agent tools (platform-free: use
them from your own assistant), `@tauler/mcp` serves them over the Model Context Protocol, and
`@tauler/cli` provides the `tauler` command. It changes dashboards only through the same validated
commands as the editor, and reads data only through a gateway, so agents inherit its read-only,
credential-free guarantees.

```sh
tauler validate dashboard.json
tauler inspect dashboard.json --json        # structure, datasets, variables, file hash
echo '[{"type":"page.update","payload":{"id":"shop","title":"Shop"}}]' \
  | tauler apply dashboard.json - --dry-run
tauler query dashboard.json monthly --config gateway.json --var 'region=["West"]'
tauler schema commands                      # every command payload as JSON Schema
```

- `--json` on every command; exit codes are stable: 0 ok, 1 invalid document or change, 2 usage
  or I/O, 3 query failed.
- `apply --expected-hash` refuses to write if the file changed since you read it; files are
  written atomically.
- Data comes from a running gateway (`--gateway URL` with `TAULER_GATEWAY_TOKEN`) or one started
  in-process from its config file (`--config`, which needs `@tauler/gateway` and the database
  adapters it uses installed alongside).

## MCP server

Register `tauler-mcp <dashboard.json>` (package `@tauler/mcp`; `tauler mcp` is the same) as a
stdio MCP server, adding `--gateway` or `--config` for data:

```sh
claude mcp add tauler -- npx -y @tauler/mcp dashboard.json --gateway http://127.0.0.1:4280
```

Tools:

| Tool                                 | Purpose                                             |
| ------------------------------------ | --------------------------------------------------- |
| `inspect_document`, `get_document`   | Read the dashboard.                                 |
| `list_widget_types`, `list_commands` | Discover what can be built, with JSON Schemas.      |
| `execute`                            | Run commands, with `dryRun` and `expectedRevision`. |
| `undo`, `redo`                       | Step through history.                               |
| `preview_dataset`, `describe_source` | Look at data through the gateway.                   |

`--read-only` allows dry runs only. Edits made to the file by someone else are picked up as
undoable changes.

Resources: `tauler://document` and `tauler://schema/{document,commands,widgets,theme}`. Prompts:
`build_dashboard` (takes a `goal`) and `review_dashboard`, step-by-step authoring workflows for
clients that show MCP prompts.

### Over HTTP

```sh
export TAULER_MCP_TOKEN=$(openssl rand -hex 32)
tauler mcp dashboard.json --config gateway.json --http --port 4290
# → Tauler MCP server listening on http://127.0.0.1:4290/mcp
```

Streamable HTTP, stateless, JSON responses. Clients send `Authorization: Bearer <token>`. Without
a token the server only listens on loopback; with one, `--host 0.0.0.0` is allowed (put TLS in
front). On loopback the Host header must name the server (DNS-rebinding protection), and requests
from browsers (with an `Origin` header) are refused. All clients share one document and one undo
history.

### Permission policy

Give an agent less than full editing power with `--policy policy.json`:

```json
{
  "tools": { "deny": ["get_document"] },
  "commands": { "allow": ["widget.*", "layout.*", "page.*"] }
}
```

Tools that are not permitted are not offered at all. Command types that are not permitted are
refused in `execute`, dry runs included (`COMMAND_NOT_ALLOWED`), and undo/redo will not revert or
replay a step that contains one, or an edit made outside the server. Patterns are names,
`prefix.*` or `*`; `deny` wins over `allow`; `"readOnly": true` is the same as `--read-only`.
Names that match no tool or command type are rejected at startup.

### Audit log

`--audit-log audit.jsonl` appends one JSON line per change attempt, refusal and dry run (tool,
command types, result, revision, error codes; client address over HTTP) to an owner-only file.
Payloads and data are not logged. Without it, the same lines go to stderr.
