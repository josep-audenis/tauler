# @tauler/collab

Several people edit one [Tauler](https://github.com/josep-audenis/tauler) dashboard at once: each
sees the others' changes and what they have selected, and undo takes back only one's own changes.
Bring your own transport, login and storage. No DOM and no Node built-ins: the hub runs in Node, a
worker or a browser.

On the server, one hub per dashboard:

```ts
import { createHub } from "@tauler/collab";

const hub = createHub(dashboard); // from openDashboard
dashboard.subscribe(({ document }) => store(document));

sockets.on("connection", (socket, request) => {
  const user = authenticate(request);
  const client = hub.join((text) => socket.send(text), { authorize: () => user.canEdit });
  socket.on("message", (data) => client.receive(String(data)));
  socket.on("close", () => client.leave());
});
```

In the page, `joinDashboard` turns the first message into a dashboard, and later ones go to it:

```ts
import { joinDashboard } from "@tauler/collab";

socket.onmessage = ({ data }) => {
  if (shared) return shared.receive(data);
  const joined = joinDashboard(data, {
    send: (text) => socket.send(text),
    name: "Anna",
    color: "#1d4ed8",
    onRejected: (errors) => toast(errors[0].message),
  });
  if (joined.ok) shared = joined.value; // a Dashboard: give it to <DashboardEditor>
};
```

See the [guide](https://tauler.josepaudenis.com/guide/collaboration), the
[example](https://github.com/josep-audenis/tauler/tree/main/examples/collab) and
[ADR-0016](https://github.com/josep-audenis/tauler/blob/main/docs/adr/0016-collaboration.md).
MIT licence.
