# Edit a dashboard *together*

With `@tauler/collab` several people edit one dashboard at once. Each sees the others' changes as they
happen and what they have selected, and undo takes back only their own changes.

```sh
npm install @tauler/collab
```

A **hub** on your server holds the dashboard and puts everyone's changes in order. In each page,
`joinDashboard` gives a dashboard that follows it, which the editor takes like any other. You bring the
transport, the login and the storage. [`examples/collab`](https://github.com/josep-audenis/tauler/tree/main/examples/collab)
is a complete app on WebSockets: `pnpm build`, then `pnpm --filter collab-example start`, and open
`http://localhost:5184/?name=Anna` in two windows.

## The server

```ts
import { createHub } from "@tauler/collab";
import { openDashboard } from "@tauler/core";

const opened = openDashboard(await load());
if (!opened.ok) throw new Error(opened.errors[0]?.message);
const dashboard = opened.value;

dashboard.subscribe(({ document }) => store(document));
const hub = createHub(dashboard);

sockets.on("connection", (socket, request) => {
  const user = authenticate(request);
  const client = hub.join((text) => socket.send(text), {
    authorize: (change, document) => user.canEdit,
  });
  socket.on("message", (data) => client.receive(String(data)));
  socket.on("close", () => client.leave());
});
```

- Keep one hub per dashboard, in one process.
- Without `authorize`, whoever connects may change anything. Check who they are before `hub.join`, which
  sends them the document. A change is `{ commands }`, `{ edits }` for an undo or redo, or `{ document }` for
  a whole new document.
- Check the `Origin` of a WebSocket, or any site a user has open can connect with their cookies.
- What your server does to `dashboard` reaches everyone as well. An
  [agent session](/guide/agents) over it edits live, in front of the people there. Its `undo` takes back the
  latest change, whoever made it.

## The page

```tsx
import { joinDashboard, type SharedDashboard } from "@tauler/collab";
import { DashboardEditor } from "@tauler/react/editor";

let shared: SharedDashboard | undefined;
let socket: WebSocket;

function connect() {
  socket = new WebSocket(url);
  socket.onmessage = ({ data }) => {
    if (shared) return shared.receive(data);
    const joined = joinDashboard(data, {
      send: (text) => socket.readyState === WebSocket.OPEN && socket.send(text),
      name: "Anna",
      color: "#1d4ed8",
      onRejected: (errors) => show(errors),
    });
    if (joined.ok) render((shared = joined.value));
  };
  socket.onclose = () => setTimeout(connect, 1000);
}

function Editor({ dashboard }: { dashboard: SharedDashboard }) {
  const peers = useSyncExternalStore(dashboard.subscribePeers, () => dashboard.peers);
  return (
    <DashboardEditor
      dashboard={dashboard}
      provider={provider}
      peers={peers}
      onSelectionChange={dashboard.select}
    />
  );
}
```

After a lost connection, connect again and give the messages to the same dashboard. What was missed comes
in, and what was changed meanwhile goes out.

Messages must not get lost while a connection lasts. They may arrive twice or out of order.

## What happens when two people meet

| They | Result |
| --- | --- |
| change different things | Both changes stay. |
| change the same setting | The later one wins. A list, such as a dataset's transforms, is one setting. |
| move widgets onto each other | The one in the way moves down. |
| remove a widget someone else is changing | It is gone. The other is told through `onRejected`. |
| add a widget at the same time | Both stay, with ids of their own. |
| add a dataset with the same name | The first stays. The other is told. |

Undo skips what someone else has changed since. If it can no longer be done, for example because a page now
has someone's widget on it, nothing changes and `onRejected` says why.

## Limits

- Everyone needs access to the data. Files imported into the playground stay in one browser, so serve shared
  data from a [gateway](/guide/gateway).
- Slicers and filters are each person's own.
- `replace` puts in a whole document, over what the others did since.
- A change is at most 1 MB as JSON (`limits.messageSize`).
