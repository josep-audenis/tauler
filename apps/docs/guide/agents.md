# CLI and MCP for agents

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
  in-process from its config file (`--config`).

## MCP server

Register `tauler mcp <dashboard.json> --config <gateway.json>` as a stdio MCP server. Tools:

| Tool                                 | Purpose                                             |
| ------------------------------------ | --------------------------------------------------- |
| `inspect_document`, `get_document`   | Read the dashboard.                                 |
| `list_widget_types`, `list_commands` | Discover what can be built, with JSON Schemas.      |
| `execute`                            | Run commands, with `dryRun` and `expectedRevision`. |
| `undo`, `redo`                       | Step through history.                               |
| `preview_dataset`, `describe_source` | Look at data through the gateway.                   |

`--read-only` allows dry runs only. Edits made to the file by someone else are picked up as
undoable changes. Change attempts are logged to stderr.
