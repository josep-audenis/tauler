# Getting started

Install the packages you need from npm (Node ≥ 20.19):

```sh
npm install @tauler/core @tauler/data @tauler/react   # viewer in a React app
npm install -g @tauler/cli                            # the tauler command
```

Or run everything from source, with pnpm 10:

```sh
git clone https://github.com/josep-audenis/tauler.git
cd tauler
pnpm install
pnpm dev        # Tauler Studio at http://localhost:5173
pnpm example    # SDK + viewer example
pnpm check      # lint + typecheck + test + build
```

Or try Tauler Studio in the browser without installing anything: the
<a href="/playground/" target="_self">playground</a> keeps your files in the browser
(IndexedDB) and never uploads them. To use databases, connect it to a
[gateway](./gateway#tauler-studio).

In Studio, open a dataset to see its rows and build its transforms step by step (filter, sort,
calculated fields, group and summarise, join…), and drag fields from the dataset's field list
onto a visual's wells.

## The packages

| Package                               | What it does                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| `@tauler/core`                        | Document schema, validation, commands, transactions, undo/redo. No DOM.                |
| `@tauler/data`                        | `DataFrame`, adapter protocol, memory/JSON/CSV/REST adapters, transforms, data engine. |
| `@tauler/react`                       | `<DashboardViewer>` and, from `@tauler/react/editor`, `<DashboardEditor>`.             |
| `@tauler/postgres`, `@tauler/mongodb` | Database adapters with native queries; install the ones the gateway's connections use. |
| `@tauler/gateway`                     | HTTP server that runs datasets so credentials never reach browsers.                    |
| `@tauler/agent`                       | Agent tools over a dashboard, with policies and audit entries. No DOM, no Node APIs.   |
| `@tauler/mcp`                         | MCP server (`tauler-mcp`) over stdio or HTTP. No third-party runtime dependencies.     |
| `@tauler/cli`                         | The `tauler` command line.                                                             |

## Change a dashboard from code

```ts
import { createDashboard } from "@tauler/core";

const dashboard = createDashboard({ title: "Sales" });

const result = dashboard.transaction([
  { type: "source.add", payload: { id: "files", adapter: "json", connectionRef: "sales-json" } },
  { type: "dataset.add", payload: { id: "sales", source: "files", query: { path: "rows" } } },
  {
    type: "widget.add",
    payload: {
      type: "line-chart",
      title: "Revenue",
      dataset: "sales",
      encoding: { x: { field: "month" }, y: { field: "revenue" } },
    },
  },
]);

if (!result.ok) console.error(result.errors); // [{ code, message, path, details }]
dashboard.undo();
const json = JSON.stringify(dashboard.toJSON(), null, 2);
```

## Render it

```tsx
import { openDashboard } from "@tauler/core";
import { createDataEngine, jsonAdapter } from "@tauler/data";
import { DashboardViewer, useDashboardDocument } from "@tauler/react";
import "@tauler/react/styles.css";

// The host maps connectionRefs to real config. Documents never hold URLs or credentials.
const provider = createDataEngine({
  adapters: [jsonAdapter],
  connections: (ref) => (ref === "sales-json" ? { url: "/sales.json" } : undefined),
});

const opened = openDashboard(storedJson); // validates untrusted input
if (!opened.ok) throw new Error(opened.errors[0]?.message);
const dashboard = opened.value;

function Page() {
  return <DashboardViewer document={useDashboardDocument(dashboard)} provider={provider} />;
}
```

`provider` is any object with `runDataset(document, datasetId, { signal, variables })`, so a host
app can serve data from its own backend without using Tauler's adapters at all. To read from
databases, point it at a [gateway](./gateway).

## Edit it, with Cancel

`<DashboardEditor>` from `@tauler/react/editor` edits the same `Dashboard`. For a view mode and
an edit mode with Cancel, remember the document when editing starts:

```tsx
import { beginEdit } from "@tauler/core";

const edit = beginEdit(dashboard); // when the user clicks Edit
// … <DashboardEditor dashboard={dashboard} provider={provider} /> …
if (edit.changed) edit.cancel(); // Cancel: back to the document as it was (undoable)
```

In the editor, new visuals get a title built from their fields, e.g. "Revenue by region". It
follows the fields as they change until someone types a title of their own. Visuals can be
clicked in the palette or dragged onto the canvas.
