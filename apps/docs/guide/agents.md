# CLI and MCP for *agents*

Packages, from the inside out: `@tauler/agent` holds the agent tools (platform-free: use
them from your own assistant), `@tauler/mcp` serves them over the Model Context Protocol, and
`@tauler/cli` provides the `tauler` command. It changes dashboards only through the same validated
commands as the editor, and reaches databases and APIs only through a gateway, so agents inherit
its read-only, credential-free guarantees.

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
stdio MCP server. With a folder of CSV and JSON files there is nothing else to set up:

```sh
claude mcp add tauler -- npx -y @tauler/mcp dashboard.json --create --data ./data
```

- `--create` starts with an empty dashboard when the file does not exist.
- `--data <folder>` offers the folder's `.csv` and `.json` files as connections named
  `file:<name>`, the name Studio gives a file it imports. Every such file directly in the folder
  can be read by the agent: keep configs and secrets out of it.
- `--gateway <url>` or `--config <gateway.json>` adds databases and APIs.
- `--browser <path>` lets the agent [see the dashboard](#pictures).

Tools:

| Tool                                 | Purpose                                             |
| ------------------------------------ | --------------------------------------------------- |
| `inspect_document`, `get_document`   | Read the dashboard.                                 |
| `list_widget_types`, `list_commands` | Every type, option and payload, as TypeScript types; with `types`, as JSON Schema. |
| `execute`                            | Run commands, with `dryRun` and `expectedRevision`; answers with what changed. |
| `replace_document`                   | Swap in a whole document, or start afresh. |
| `undo`, `redo`                       | Step through history.                               |
| `list_connections`, `describe_source` | Find data: connections, then their tables, fields and starter queries. |
| `preview_dataset`                    | A dataset's first rows, filtered by variables if given. |
| `check_dashboard`                    | Run the data as a viewer would and report what would not show. |
| `read_dashboard`                     | The numbers each visual shows, filtered by variables if given. |
| `view_dashboard`                     | A picture of a page or a visual, with `--browser`.  |

The server tells the model how to work with them when it connects; `session.instructions` in
`@tauler/agent` has the same text for your own assistant's system prompt.

`--read-only` allows dry runs only. Edits made to the file by someone else are picked up as
undoable changes.

Resources: `tauler://document` and `tauler://schema/{document,commands,widgets,theme}`. Prompts:
`build_dashboard` (takes a `goal`) and `review_dashboard`, step-by-step authoring workflows for
clients that show MCP prompts.

### What a person does, and how an agent does it

| In the editor or Studio                                     | Agent                                                           |
| ----------------------------------------------------------- | --------------------------------------------------------------- |
| Add, drop, duplicate or delete a visual; change its type    | `execute`: `widget.add`, `.duplicate`, `.remove`, `.changeType` |
| Bind fields, title, description, format pane                | `widget.setEncoding`, `widget.update`                           |
| Filter other visuals on click                               | `widget.update` with `interactions`                             |
| Move and resize, push others aside, move to another page    | `layout.move`, `layout.resize` with `collision: "push"`         |
| Grid columns and row height, theme, dashboard title         | `layout.update`, `theme.update`, `dashboard.updateMetadata`     |
| Add, rename and delete pages                                | `page.add`, `.update`, `.remove` (and `.move`, to reorder)      |
| Add and remove variables                                    | `variable.add`, `.remove` (and `.update`)                       |
| Browse a source, add a dataset, edit its query and steps    | `describe_source`, `dataset.add`, `.update`, `.remove`          |
| Import a CSV or JSON file                                   | `--data`: `list_connections`, `source.add`                      |
| Add a gateway connection as a source                        | `list_connections`, `source.add`                                |
| See rows and fields, try a slicer                           | `preview_dataset` with `variables`                              |
| Read the numbers on a visual                                | `read_dashboard`                                                |
| See failing datasets and "Invalid field" on a visual        | `check_dashboard`                                               |
| Undo, redo                                                  | `undo`, `redo`                                                  |
| New, open a document                                        | `--create`, `replace_document`                                  |
| Export                                                      | Not needed: the file is saved after every change                |
| Connect to a gateway                                        | The operator's: `--gateway`, `--config`                         |
| See how the dashboard looks                                 | `--browser`: `view_dashboard`                                   |

### Numbers

`read_dashboard` gives an agent the values people see, without a picture or a browser: enough to answer "why is
revenue down in the South?" or to check its own work.

```json
{
  "page": "overview",
  "variables": { "region": [] },
  "widgets": [
    { "id": "revenue", "type": "kpi", "title": "Revenue", "rows": [{ "value": 1098305 }], "rowCount": 1 },
    { "id": "regions", "type": "bar-chart", "rows": [{ "region": "North", "revenue": 474235 }], "rowCount": 3 }
  ]
}
```

- Rows are grouped and combined as the visual does it. Numbers are not rounded or formatted: a KPI that shows
  "1.1M" gives 1098305.
- A region map that finds one region under two names, such as "ES" and "Spain", gives a row for each name.
- `totals` has what a matrix or a waterfall adds, and `errors` why a visual shows no data.
- It reads one page, or one `widget`, and the first 20 rows of each visual unless `limit` asks for more.
- The server does not know what a person has open or selected. Pass their `page` and `variables` to read what
  they see.

### Pictures

With a picture an agent notices what data checks cannot: labels that overlap, a legend that crowds
the chart, a table too narrow to read. Install `@tauler/picture` next to the server and give it the
path of a Chrome, Edge or Chromium on the machine:

```sh
npm install @tauler/mcp @tauler/picture
claude mcp add tauler -- npx tauler-mcp dashboard.json --data ./data --browser /usr/bin/google-chrome
```

`view_dashboard` then draws a page 1200 pixels wide and as tall as its rows, or one `widget` at the size
it has there. `variables` filters it as a slicer would, and `theme` shows it light or dark. A picture
takes a second or two.

- Nothing is searched for or downloaded: without `--browser` the tool is not offered.
- The server reads the data and hands it over. The browser runs with a temporary profile of its
  own and no network, gets none of the server's credentials, and is stopped after every picture.
- Its sandbox stays on, and as root Chrome refuses to start with it. In a container, run the server as
  another user.
- Numbers and dates follow the server's language, and fonts are the ones installed there. A visual your
  app draws with its own renderer shows as an unknown type.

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
Names that match no tool or command type are rejected at startup. Under a `commands` rule
`replace_document` is not offered, as a whole document cannot be held to it; denying `execute`
denies it too, and denying `preview_dataset` denies `check_dashboard`, `read_dashboard` and `view_dashboard`. `list_connections` gives names
and adapters, never data; deny it to hide those too.

### Queries only agents write

A host can have a query language that people should not see, such as a semantic model or a set of saved
queries. Write an [adapter](./adapters) for it with a `queryGuide`, which `list_connections` passes on to the
agent. Then turn off `canEditData` in the [editor](./getting-started#choose-what-people-can-change): people see and
use the datasets, and only the agent writes their queries.

### Audit log

`--audit-log audit.jsonl` appends one JSON line per change attempt, refusal and dry run (tool,
command types, result, revision, error codes; client address over HTTP) to an owner-only file.
Payloads and data are not logged. Without it, the same lines go to stderr.
