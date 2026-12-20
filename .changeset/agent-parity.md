---
"@tauler/agent": minor
"@tauler/mcp": minor
"@tauler/core": minor
"@tauler/data": minor
"@tauler/react": patch
---

Let agents do what a person does in the editor and Studio, in fewer calls.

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
