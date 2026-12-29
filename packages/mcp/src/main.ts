import { readFileSync } from "node:fs";
import type { Readable, Writable } from "node:stream";
import { parseArgs } from "node:util";
import { connectData } from "./data.js";
import { createDocument } from "./document.js";
import { auditToFile, loadPolicy, openDocumentSession } from "./host.js";
import { serveHttp } from "./http.js";
import { createMcpHandler } from "./protocol.js";
import { serveLines } from "./stdio.js";

export const MCP_USAGE = `Usage: tauler-mcp <dashboard.json> [options]   (also: tauler mcp <dashboard.json> ...)

Serves a dashboard document to an AI agent over the Model Context Protocol (stdio by default).

  --create                       Start with an empty dashboard if the file does not exist.
  --data <folder>                The folder's CSV and JSON files as data (nothing else to set up).
  --browser <path>               Pictures of the dashboard for the agent, drawn by this Chrome, Edge
                                 or Chromium (needs @tauler/picture, and data).
  --read-only                    Refuse changes (dry runs only).
  --policy <policy.json>         Limit the tools offered and the command types accepted.
  --audit-log <file.jsonl>       Append one JSON line per change attempt (default: stderr).
  --http                         Serve Streamable HTTP at /mcp instead of stdio.
  --host <address>               HTTP interface (default 127.0.0.1; others need a token).
  --port <port>                  HTTP port (default 4290).
                                 HTTP clients send TAULER_MCP_TOKEN as a bearer token.
  --gateway <url>                Data through a running Tauler gateway (TAULER_GATEWAY_TOKEN).
  --config <gateway.json>        Data through a gateway run in this process (needs @tauler/gateway).`;

export interface McpIo {
  stdin: Readable;
  stdout: Writable;
  stderr: (text: string) => void;
  env: Record<string, string | undefined>;
}

const defaultIo: McpIo = {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: (t) => process.stderr.write(t),
  env: process.env,
};

const VERSION = (
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    version: string;
  }
).version;

/** Run the MCP server; resolves to an exit code when stdio input ends or startup fails. */
export async function runMcp(argv: readonly string[], io: McpIo = defaultIo): Promise<number> {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (error) {
    io.stderr(`${(error as Error).message}\n\n${MCP_USAGE}\n`);
    return 2;
  }
  const { values: o, positionals } = parsed;
  if (o.help) {
    io.stderr(`${MCP_USAGE}\n`);
    return 0;
  }
  const file = positionals[0];
  if (!file || positionals.length > 1) {
    io.stderr(`Give one dashboard document file.\n\n${MCP_USAGE}\n`);
    return 2;
  }
  const port = o.port === undefined ? undefined : Number(o.port);
  if (port !== undefined && !(Number.isInteger(port) && port >= 0 && port < 65536)) {
    io.stderr(`--port must be a port number, not "${o.port}".\n`);
    return 2;
  }
  try {
    const policy = o.policy ? await loadPolicy(o.policy) : undefined;
    const audit = o["audit-log"] ? auditToFile(o["audit-log"]) : undefined;
    // Fails early if the log cannot be written, and records how the server was started.
    audit?.({
      time: new Date().toISOString(),
      event: "start",
      file,
      transport: o.http ? "http" : "stdio",
      readOnly: o["read-only"] === true || policy?.readOnly === true,
      ...(o.policy ? { policy: o.policy } : {}),
    });
    if (o.browser && !(o.data || o.gateway || o.config))
      throw new Error("--browser needs data to draw: add --data, --gateway or --config.");
    const picture = o.browser ? await connectBrowser(o.browser) : undefined;
    const data = await connectData({
      gateway: o.gateway,
      token: io.env.TAULER_GATEWAY_TOKEN,
      config: o.config,
      folder: o.data,
    });
    if (o.create) await createDocument(file);
    const session = await openDocumentSession({
      path: file,
      readOnly: o["read-only"] === true,
      policy,
      provider: data?.provider,
      connections: data?.provider.listConnections,
      picture,
      ...(audit ? { audit } : {}),
    });
    const handle = createMcpHandler(session, {
      name: "tauler",
      version: VERSION,
      instructions: session.instructions,
    });
    if (o.http) {
      const http = await serveHttp(handle, {
        ...(o.host ? { host: o.host } : {}),
        ...(port !== undefined ? { port } : {}),
        token: io.env.TAULER_MCP_TOKEN,
      });
      io.stderr(`Tauler MCP server listening on ${http.url}\n`);
      return 0; // the listening server keeps the process alive
    }
    await serveLines(io.stdin, io.stdout, handle);
    await data?.close();
    return 0;
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`);
    return 2;
  }
}

async function connectBrowser(browser: string) {
  let picture: typeof import("@tauler/picture");
  try {
    picture = await import("@tauler/picture");
  } catch (error) {
    if ((error as { code?: string }).code !== "ERR_MODULE_NOT_FOUND") throw error;
    throw new Error("--browser needs @tauler/picture: npm install @tauler/picture.");
  }
  return picture.createPictures({ browser });
}

function parse(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      create: { type: "boolean" },
      data: { type: "string" },
      browser: { type: "string" },
      "read-only": { type: "boolean" },
      policy: { type: "string" },
      "audit-log": { type: "string" },
      http: { type: "boolean" },
      host: { type: "string" },
      port: { type: "string" },
      gateway: { type: "string" },
      config: { type: "string" },
    },
  });
}
