// The hub of one dashboard over WebSockets, and the built page. `pnpm start`, or after a build:
// node server.mjs [--port 5184] [--file dashboard.json]. With a file, the dashboard is kept there.
//
// An example, not a product: there is no login. An app checks who connects, and passes `authorize`
// to `hub.join` for those who may only look.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname } from "node:path";
import { parseArgs } from "node:util";
import { createHub } from "@tauler/collab";
import { openDashboard } from "@tauler/core";
import { WebSocketServer } from "ws";

const { values } = parseArgs({
  options: { port: { type: "string", default: "5184" }, file: { type: "string" } },
});
const port = Number(values.port);
const file = values.file;

const sample = new URL("src/dashboard.json", import.meta.url);
const opened = openDashboard(readFileSync(file && existsSync(file) ? file : sample, "utf8"));
if (!opened.ok) throw new Error(opened.errors.map((e) => `${e.path} ${e.message}`).join("\n"));
const dashboard = opened.value;

if (file)
  dashboard.subscribe(({ document }) => {
    try {
      // Written beside it and renamed over it: a crash never leaves half a file.
      writeFileSync(`${file}.tmp`, `${JSON.stringify(document, null, 2)}\n`);
      renameSync(`${file}.tmp`, file);
    } catch (error) {
      // The dashboard is still here, and the next change saves it whole.
      console.error(`Not saved: ${error.message}`);
    }
  });
const hub = createHub(dashboard);

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer((request, response) => {
  // The page and its assets, by name: nothing else in the folder is served.
  const name = request.url?.split("?")[0] ?? "/";
  const path = /^\/assets\/[\w-]+\.(js|css)$/.test(name) ? name : name === "/" && "/index.html";
  const found = path && new URL(`dist${path}`, import.meta.url);
  if (!found || !existsSync(found)) return response.writeHead(404).end();
  response.writeHead(200, { "content-type": TYPES[extname(path)] });
  response.end(readFileSync(found));
});

const sockets = new WebSocketServer({
  server,
  // In bytes, and above the hub's own limit: the hub says no to one change, this ends the connection.
  maxPayload: 4_000_000,
  // Without this, any website open in a browser on this machine could connect.
  verifyClient: ({ origin }) => origin === `http://localhost:${port}`,
});
sockets.on("connection", (socket) => {
  const client = hub.join((text) => socket.send(text));
  socket.on("message", (data) => client.receive(String(data)));
  socket.on("close", () => client.leave());
  socket.on("error", () => socket.terminate());
});

server.listen(port, "localhost", () => console.log(`http://localhost:${port}`));
