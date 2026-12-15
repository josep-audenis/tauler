import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServerFactory, type McpOptions } from "./mcp.js";

export interface McpHttpOptions extends McpOptions {
  /** Interface to listen on. Default 127.0.0.1. */
  host?: string;
  /** Port; 0 picks a free one. Default 4290. */
  port?: number;
  /** Bearer token clients must send. Required unless `host` is a loopback address. */
  token?: string | undefined;
  /** Largest accepted request body. Default 1 MiB. */
  bodyLimit?: number;
}

export interface McpHttpServer {
  /** The MCP endpoint, e.g. http://127.0.0.1:4290/mcp. */
  url: string;
  close(): Promise<void>;
}

const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|localhost)$/;

function send(res: ServerResponse, status: number, message: string, headers = {}) {
  if (res.headersSent) return;
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

async function readBody(req: IncomingMessage, limit: number): Promise<string | undefined> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * MCP over Streamable HTTP (stateless, JSON responses) at `/mcp`. Every request gets a fresh
 * protocol server over the same document, history and call queue.
 *
 * Guards: a bearer token (mandatory off loopback); on loopback, the Host header must name this
 * server, so a web page cannot reach it through DNS rebinding; requests that carry an Origin
 * header (that is, from browsers) are refused; bodies are size-limited.
 */
export async function serveHttp(options: McpHttpOptions): Promise<McpHttpServer> {
  const host = options.host ?? "127.0.0.1";
  const loopback = LOOPBACK.test(host);
  if (!options.token && !loopback)
    throw new Error(
      `Refusing to serve MCP on ${host} without a token: set TAULER_MCP_TOKEN, or listen on a loopback address.`,
    );
  const expected = options.token ? createHash("sha256").update(options.token).digest() : undefined;
  const authorized = (header: string | undefined) => {
    if (!expected) return true;
    const match = /^Bearer (.+)$/.exec(header ?? "");
    return (
      !!match?.[1] && timingSafeEqual(createHash("sha256").update(match[1]).digest(), expected)
    );
  };
  const limit = options.bodyLimit ?? 1024 * 1024;
  const factory = await createMcpServerFactory(options);
  let allowedHosts: string[] = [];

  const server = createServer(async (req, res) => {
    try {
      if (new URL(req.url ?? "/", "http://x").pathname !== "/mcp")
        return send(res, 404, "Not found: the MCP endpoint is /mcp.");
      if (loopback && !allowedHosts.includes(req.headers.host ?? ""))
        return send(res, 403, "Invalid Host header.");
      if (req.headers.origin !== undefined)
        return send(res, 403, "Browser requests (with an Origin header) are not accepted.");
      if (!authorized(req.headers.authorization))
        return send(res, 401, "Missing or invalid bearer token.", {
          "www-authenticate": "Bearer",
        });
      if (req.method !== "POST")
        return send(res, 405, "Only POST is supported (stateless server).", { allow: "POST" });
      const text = await readBody(req, limit);
      if (text === undefined) return send(res, 413, "Request body too large.");
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return send(res, 400, "Request body is not JSON.");
      }

      const mcp = factory({ transport: "http", remote: req.socket.remoteAddress });
      // No session id generator: stateless, each POST stands alone.
      const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
      res.on("close", () => {
        void transport.close();
        void mcp.close();
      });
      await mcp.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch {
      send(res, 500, "Internal error.");
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 4290, host, () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`, `${host}:${port}`];
  const urlHost = host.includes(":") ? `[${host}]` : host;
  return {
    url: `http://${urlHost}:${port}/mcp`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
