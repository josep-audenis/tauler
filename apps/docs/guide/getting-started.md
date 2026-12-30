# Getting *started*

Tauler stores a dashboard as a JSON document. You can build it in Studio, render it in React,
and edit it from code or an AI agent using the same commands.

## Try it in your browser

<QuickStart />

In the demo, choose **Edit dashboard** to change a chart, then **Export JSON** to keep
your version. Resetting or reloading clears your edits. Studio saves your work separately
in this browser. To connect a database, use the [gateway](./gateway#tauler-studio).

In Studio, drop a CSV or JSON file anywhere on the window, or choose **Import a file** or
**Use sample**. Then pick a chart on the canvas.
Select a dataset to preview its rows and add transforms. Select a chart to change its
fields under **Data** or customize its appearance under **Format**. On a small screen,
switch between **Visuals**, **Canvas** and **Settings** to reach those controls.

## Install

Install the packages you need from npm (Node ≥ 20.19):

```sh
# Embed a dashboard in React
npm install @tauler/core @tauler/data @tauler/react

# Work from the command line
npm install -g @tauler/cli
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

Tauler is in early development. APIs may change between minor versions.

## The packages

| Package                               | What it does                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| `@tauler/core`                        | Document schema, validation, commands, transactions, undo/redo. No DOM.                |
| `@tauler/data`                        | `DataFrame`, adapter protocol, memory/JSON/CSV/REST adapters, transforms, data engine. |
| `@tauler/react`                       | `<DashboardViewer>` and, from `@tauler/react/editor`, `<DashboardEditor>`.             |
| `@tauler/postgres`, `@tauler/mongodb` | Database adapters with native queries; install the ones the gateway's connections use. |
| `@tauler/gateway`                     | HTTP server that runs datasets so credentials never reach browsers.                    |
| `@tauler/collab`                      | Several people edit one dashboard at once: a hub and a shared dashboard. No transport. |
| `@tauler/agent`                       | Agent tools over a dashboard, with policies and audit entries. No DOM, no Node APIs.   |
| `@tauler/mcp`                         | MCP server (`tauler-mcp`) over stdio or HTTP. No third-party runtime dependencies.     |
| `@tauler/picture`                     | Pictures of a dashboard for agents, drawn by an installed Chrome, Edge or Chromium.    |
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
clicked in the Insert tab or dragged from it onto the canvas.

### Save on its own

`createAutosave` saves a dashboard a moment after it changes, one save at a time, and tells you how that is
going. Your `save` stores the document over the version it was based on and answers with the new one, so your
backend can refuse to overwrite somebody else's work:

```tsx
import { createAutosave } from "@tauler/react/editor";

const autosave = createAutosave(dashboard, {
  version: stored.version,
  save: async (document, version) => {
    const response = await fetch(`/api/dashboards/${document.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", "if-match": String(version) },
      body: JSON.stringify(document),
    });
    if (!response.ok) throw new Error(`Not saved (${response.status})`);
    return (await response.json()).version;
  },
});

autosave.subscribe(() => showStatus(autosave.state.status)); // "saved", "dirty", "saving" or "error"
await autosave.flush(); // before leaving the page, or to try again after an error
autosave.load(old.document, old.version); // restore a version: not saved again
autosave.stop();
```

### Choose what people can change

`permissions` turns off parts of the editor. Everything is allowed by default:

| Permission         | Allows                                                                  |
| ------------------ | ----------------------------------------------------------------------- |
| `canAddWidgets`    | Adding and duplicating visuals                                          |
| `canDeleteWidgets` | Deleting visuals                                                        |
| `canEditWidgets`   | Changing visuals: type, fields, format, title, click; and the theme     |
| `canEditLayout`    | Moving and resizing visuals, the grid and the pages                     |
| `canEditData`      | Sources, datasets, their queries and transforms, and variables          |

For people who may only arrange a report, turn off all but `canEditLayout`. These settings are for the
interface: check on your server who may store a document.

### Change the ribbon

The ribbon under the toolbar has three tabs: Home formats the selected visual, Insert adds pages
and visuals, each with its picture, and Design sets the theme. A fourth one, Visual, shows while a
visual is selected and changes its type, title and fields. `ribbon={false}` hides the ribbon. Pass
your own tabs to replace it, starting from `defaultRibbonTabs` or from single `ribbonItems`:

```tsx
import {
  DashboardEditor,
  defaultRibbonTabs,
  ribbonItems,
  type RibbonTab,
} from "@tauler/react/editor";

const review: RibbonTab = {
  key: "review",
  label: "Review",
  groups: [
    { label: "Visual", rows: [[ribbonItems.duplicate, ribbonItems.delete]] },
    {
      label: "Status",
      rows: [
        [
          {
            key: "approve",
            label: "Approve",
            enabled: ({ selected }) => selected !== null,
            onClick: ({ selected, run }) =>
              run("Approved", {
                type: "widget.update",
                payload: { id: selected, changes: { description: "Approved" } },
              }),
          },
        ],
      ],
    },
  ],
};

const tabs = [...defaultRibbonTabs, review]; // outside the component

<DashboardEditor dashboard={dashboard} provider={provider} ribbon={tabs} />;
```

A group has one or two rows. For anything other than a button, give an item `render(context)`
instead of `onClick`; `RibbonDropdown` is a large button that opens a panel of yours. A tab with
`when(context)` shows only while that returns true. `run` takes the same [commands](./documents) as
the SDK, so undo and validation work as everywhere else.

### Open the side panels

Two buttons on the ribbon, Data and Settings, open panels beside the canvas: one with the sources,
datasets and variables, the other with every setting of the selected visual or of the report. They
start closed. `panels` starts with both open and also lists the visuals in the first one:

```tsx
<DashboardEditor dashboard={dashboard} provider={provider} panels />;
```

In an editor of up to 900 pixels wide the panels float over the canvas, one at a time, and start
closed in any case. Without a ribbon both always show.
