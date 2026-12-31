import { joinDashboard, type SharedDashboard } from "@tauler/collab";
import { createDataEngine, fromRows, memoryAdapter } from "@tauler/data";
import { DashboardEditor } from "@tauler/react/editor";
import "@tauler/react/styles.css";
import "@tauler/react/editor.css";
import { StrictMode, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";

const COLORS = ["#c2410c", "#1d4ed8", "#15803d", "#7e22ce", "#be123c", "#0f766e"];
const name = new URL(location.href).searchParams.get("name") || "Guest";

// Everyone needs the data too: here it is in the page, in an app it comes from a gateway.
const provider = createDataEngine({
  adapters: [memoryAdapter],
  connections: () => ({
    tables: {
      sales: fromRows([
        { region: "North", revenue: 37800, orders: 174 },
        { region: "South", revenue: 29205, orders: 140 },
        { region: "West", revenue: 24147, orders: 115 },
      ]),
    },
  }),
});

let shared: SharedDashboard | undefined;
let socket: WebSocket;
/** What the toolbar says about the connection. */
let status = "Connecting…";
const listeners = new Set<() => void>();
const say = (text: string) => {
  status = text;
  for (const listener of [...listeners]) listener();
};

function connect() {
  socket = new WebSocket(`ws://${location.host}`);
  socket.onopen = () => shared && say("");
  socket.onmessage = ({ data }) => {
    // Every connection starts with the document: the first one makes the shared dashboard, a later
    // one brings it up to date and sends what was changed meanwhile.
    if (shared) shared.receive(data);
    else {
      const joined = joinDashboard(data, {
        send: (text) => socket.readyState === WebSocket.OPEN && socket.send(text),
        name,
        color: COLORS[Math.floor(Math.random() * COLORS.length)] as string,
        onRejected: (errors) => {
          const notice = `Not kept: ${errors.map((e) => e.message).join(" ")}`;
          say(notice);
          setTimeout(() => status === notice && say(""), 5000);
        },
        onStopped: () => {
          socket.onclose = null;
          socket.close();
          say("This page is out of date. Reload it.");
        },
      });
      if (!joined.ok) return say(joined.errors.map((e) => e.message).join(" "));
      shared = joined.value;
      say("");
    }
  };
  socket.onclose = () => {
    say("Offline: your changes are sent when you are back.");
    setTimeout(connect, 1000);
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function Editor({ dashboard, message }: { dashboard: SharedDashboard; message: string }) {
  const peers = useSyncExternalStore(dashboard.subscribePeers, () => dashboard.peers);
  return (
    <DashboardEditor
      dashboard={dashboard}
      provider={provider}
      peers={peers}
      onSelectionChange={dashboard.select}
      brand={<strong>Tauler · together</strong>}
      toolbar={
        <span role="status">
          {message || `${name} (you)${peers.map((peer) => `, ${peer.name}`).join("")}`}
        </span>
      }
    />
  );
}

function App() {
  const message = useSyncExternalStore(subscribe, () => status);
  return shared ? <Editor dashboard={shared} message={message} /> : <p>{message}</p>;
}

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");
document.documentElement.style.height = document.body.style.height = root.style.height = "100%";
document.body.style.margin = "0";
connect();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
