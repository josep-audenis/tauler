# ADR-0016: Several people on one dashboard: a hub that orders their changes

Status: Accepted (2026-12-30)

## Context

Real-time collaboration was on the roadmap's deferred list. Every change is already a command, a
piece of JSON that gives the same result on the same document, and
[ADR-0003](0003-command-based-mutations.md) named commands as the format collaboration would use.
Foli, a sibling project, has the same feature for text documents (its ADR-0012): one authority puts
the changes in order, and each client keeps its own unconfirmed changes on top.

## Decision

**A hub orders the changes; it is not a CRDT.** One process holds the document. A client sends one
change made at the version it knows. The hub makes it with the core engine, or refuses it, and sends
it to everyone. A client whose version is behind catches up and sends its change again. A CRDT would
merge without asking the engine, and could leave what the engine refuses: overlapping widgets, a
dataset removed while a new widget uses it.

**`@tauler/collab`** (new; no DOM, no Node built-ins; `zod` only) has two functions:

- `createHub(dashboard)` wraps an ordinary dashboard. `hub.join(send, { authorize })` is one
  connection. What the server does to the dashboard itself reaches everyone too.
- `joinDashboard(firstMessage, { send, name, color })` gives a `SharedDashboard`: a `Dashboard`, so
  the editor and any other code take it as they are, with `receive`, `peers` and `select`.

The app keeps the transport, the login and the storage.

**Three kinds of change travel:** a transaction (`commands`), an undo or redo (`edits`), and a whole
document put in place of the current one (`document`).

**Undo is a person's own.** The engine's undo restores a snapshot, which would take back what others
did since. A shared dashboard undoes the difference its own change made, entry by entry, and only
where the document still has what that change left. Each entry carries the value it replaces, so the
hub checks again when it arrives. This is worked out from two documents: no command needs an inverse,
which ADR-0003 rejected.

**A change that no longer fits is dropped alone.** If someone removed the widget it was for, the
client takes that change back, tells the app why (`onRejected`) and keeps the rest.

**New ids carry the client's number** (`bar-chart-3-1`), so two charts added at once are two charts.
Core gains `newId`, an option of a dashboard and a function on it, and the editor asks it for ids.
Datasets, sources and variables keep the names people give them: if two add the same name at once,
the second is dropped with `ALREADY_EXISTS`.

**Presence** is a name, a colour and the selected widget. It is never in the document. The editor
draws it from `peers` and tells the host what is selected through `onSelectionChange`.

## Safety

- Messages are untrusted. The hub checks their size and shape, makes the change with the engine that
  validates any document, and refuses it without changing anything when that fails.
- `authorize(change, document)` belongs to the connection, so a client cannot claim to be another.
- Names and colours in presence are what the client says. An app that needs them to be true writes
  them into the `presence` messages before it gives them to `receive`.

## Consequences

- One process per document. Scaling is per document.
- A client can lose its connection, go on editing and come back. Its changes are sent one at a time.
- Two people changing one setting: the later one wins. Lists such as a dataset's transforms count as
  one setting.
- The hub keeps about 5 MB of recent changes. A client further behind gets the document instead, and
  may then be told a change was not kept when it had arrived just before the connection was lost.
- Restarting the server keeps clients' unsent changes, as long as the app stored the document.
- Everyone needs the data. Files imported into Studio stay in one browser; use a gateway.
- `replace` and `beginEdit(...).cancel()` put back a whole document, over what others did.
- `ws` (MIT, no dependencies, 159 kB) is used by `examples/collab` only.

Reverse this (take a CRDT) if people must edit for days without a server, or without one at all.

Left out: a Share button in Studio, mouse cursors, comments, and joining through the MCP server.
