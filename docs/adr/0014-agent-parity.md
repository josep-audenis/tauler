# ADR-0014: An agent can do what a person can, in few calls

Status: Accepted (2026-12-20)

## Context

The agent tools had every command the editor has, but a check against what a person does in the
editor and Studio found gaps around them. `list_widget_types` had grown with the visuals to
226,000 characters: clients such as Claude Code refuse answers over 25,000 tokens, so an agent
could not read it at all. `list_commands` was 41,000 and left out what `theme.update` takes. A
chart bound to a field that does not exist was accepted without a warning, though a person sees
"Invalid field" on it. Nothing listed the gateway's connections, imported a file, or started a new
dashboard. And the instructions asked for a dry run before every change, each answering with the
whole document.

## Decision

- **Discovery as TypeScript types.** `list_widget_types` and `list_commands` answer with every
  type and payload written as TypeScript types, shared parts once (about 16,000 and 8,000
  characters); `types` gives the JSON Schema of the ones named. A test holds the sizes. Merge
  patches name the schema they patch (`mergePatchOf` in `describeCommands`).
- **Answers say what changed.** `execute`, `undo` and `redo` return the entries that changed
  (`changed`), including widgets placed automatically or pushed aside. A dry run returns the same
  instead of the document. Changes are atomic and undoable, so the instructions say to apply them
  directly.
- **`check_dashboard`** runs every dataset and reports what a viewer would see go wrong. It returns
  fields and row counts, no rows. It stays quiet about a field where only some values fit.
- **`list_connections`** (from the gateway's capabilities) and **`replace_document`**.
- **`--data <folder>`** (MCP server): CSV and JSON files directly in one folder are connections
  `file:<name>`, Studio's name for imported files, read in this process. This amends ADR-0010's
  "data only through a gateway", which still holds for anything with credentials. Refs match only
  listed names and symbolic links are not listed, so nothing outside the folder can be read; the server refuses a
  folder that holds its gateway config. **`--create`** starts an empty dashboard.
- **Policies keep their meaning.** A tool that could stand in for a denied one is denied with it:
  `replace_document` with `execute`, `check_dashboard` with `preview_dataset`. Under a command
  policy `replace_document` is not offered.
- **Instructions come from `@tauler/agent`** (`session.instructions`), so an in-app assistant gets
  the ones MCP clients do. They name only tools offered and stay under 2,000 characters.

## Consequences

- The answers of `list_widget_types`, `list_commands` and dry runs changed shape. The schemas are
  still at `tauler schema` and the MCP resources.
- An agent still cannot see a picture of the dashboard, and the server still edits one file.
