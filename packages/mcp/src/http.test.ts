import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createDashboard } from "@tauler/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createMcpHandler,
  documentText,
  type McpHttpServer,
  openDocumentSession,
  serveHttp,
} from "./index.js";

let dir: string;
let file: string;
let server: McpHttpServer | undefined;
let audit: Record<string, unknown>[];
const clients: Client[] = [];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tauler-mcp-http-"));
  file = join(dir, "dashboard.json");
  await writeFile(file, documentText(createDashboard({ id: "d", title: "D" }).document));
  audit = [];
});
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close();
  await server?.close();
  server = undefined;
  await rm(dir, { recursive: true, force: true });
});

async function handler() {
  const session = await openDocumentSession({ path: file, audit: (e) => audit.push(e) });
  return createMcpHandler(session, { name: "tauler", version: "test" });
}

async function start(token?: string) {
  server = await serveHttp(await handler(), { port: 0, token });
  return server.url;
}

async function client(url: string, token?: string) {
  const c = new Client({ name: "test", version: "1.0.0" });
  await c.connect(
    new StreamableHTTPClientTransport(
      new URL(url),
      token ? { requestInit: { headers: { authorization: `Bearer ${token}` } } } : {},
    ),
  );
  clients.push(c);
  return c;
}

const initialize = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "raw", version: "1" },
  },
};
const post = (url: string, headers: Record<string, string> = {}, body: unknown = initialize) =>
  fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("MCP over HTTP", () => {
  it("serves tools to several clients that share one document and history", async () => {
    const url = await start("s3cret-token-value");
    const a = await client(url, "s3cret-token-value");
    const b = await client(url, "s3cret-token-value");
    expect((await a.listTools()).tools.map((t) => t.name)).toContain("execute");
    await a.callTool({
      name: "execute",
      arguments: {
        commands: [{ type: "dashboard.updateMetadata", payload: { title: "From A" } }],
      },
    });
    const seen = await b.callTool({ name: "inspect_document", arguments: {} });
    expect(JSON.parse((seen.content as { text: string }[])[0]?.text ?? "")).toMatchObject({
      title: "From A",
      revision: 1,
    });
    await b.callTool({ name: "undo", arguments: {} });
    expect(JSON.parse(await readFile(file, "utf8")).metadata.title).toBe("D");
    expect(audit.map((e) => [e.tool, e.transport, typeof e.remote])).toEqual([
      ["execute", "http", "string"],
      ["undo", "http", "string"],
    ]);
  });

  it("requires the bearer token", async () => {
    const url = await start("s3cret-token-value");
    const missing = await post(url);
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toBe("Bearer");
    expect((await post(url, { authorization: "Bearer wrong" })).status).toBe(401);
    expect((await post(url, { authorization: "Bearer s3cret-token-value" })).status).toBe(200);
  });

  it("refuses browser origins, foreign Host headers, other paths and methods, big bodies", async () => {
    const url = await start();
    expect((await post(url)).status).toBe(200); // loopback without a token
    const note = await post(url, {}, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect([note.status, await note.text()]).toEqual([202, ""]);
    expect((await post(url, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(url.replace("/mcp", "/other"))).status).toBe(404);
    expect((await fetch(url)).status).toBe(405);
    expect((await post(url, {}, "{not json")).status).toBe(400);
    expect((await post(url, {}, "x".repeat(2 * 1024 * 1024))).status).toBe(413);

    // DNS rebinding: a page on evil.example resolving to 127.0.0.1 sends its own Host.
    const { request } = await import("node:http");
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(url, {
        method: "POST",
        headers: { host: "evil.example", "content-type": "application/json" },
      });
      req.on("response", (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on("error", reject);
      req.end(JSON.stringify(initialize));
    });
    expect(status).toBe(403);
  });

  it("will not listen beyond loopback without a token", async () => {
    await expect(serveHttp(await handler(), { host: "0.0.0.0", port: 0 })).rejects.toThrow(
      /without a token/,
    );
  });
});
