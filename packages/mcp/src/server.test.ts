import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, truncate, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { type JSONRPCMessage, JSONRPCMessageSchema } from "@modelcontextprotocol/sdk/types.js";
import { createDashboard } from "@tauler/core";
import { JSON_MAX_BYTES, memoryAdapter } from "@tauler/data";
import { createGateway } from "@tauler/gateway";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditToFile,
  connectData,
  createDocument,
  createMcpHandler,
  type DataAccess,
  type DocumentSessionOptions,
  documentText,
  loadDocument,
  openDocumentSession,
  runMcp,
  serveLines,
} from "./index.js";

let dir: string;
let file: string;
let audit: Record<string, unknown>[];
let client: Client;
let serving: Promise<void>;
/** Every line the server wrote, for checks the SDK client does not make. */
let written: string[];

function sample() {
  const dash = createDashboard({ id: "sales", title: "Sales" });
  dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "dataset.add", payload: { id: "rows", source: "mem", query: { table: "sales" } } },
  ]);
  return dash.document;
}

/**
 * The SDK client over the same bytes stdio would carry: each line the server writes must parse
 * as an MCP message by the SDK's own schema, as its stdio transport requires.
 */
class LineTransport implements Transport {
  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;
  constructor(
    private readonly toServer: PassThrough,
    private readonly fromServer: PassThrough,
  ) {}
  async start() {
    createInterface({ input: this.fromServer }).on("line", (line) => {
      written.push(line);
      this.onmessage?.(JSONRPCMessageSchema.parse(JSON.parse(line)));
    });
  }
  async send(message: JSONRPCMessage) {
    this.toServer.write(`${JSON.stringify(message)}\n`);
  }
  async close() {
    this.toServer.end();
    this.onclose?.();
  }
}

async function connect(options: Partial<DocumentSessionOptions> = {}) {
  const session = await openDocumentSession({
    path: file,
    audit: (e) => audit.push(e),
    ...options,
  });
  const handle = createMcpHandler(session, { name: "tauler", version: "test" });
  const toServer = new PassThrough();
  const fromServer = new PassThrough();
  serving = serveLines(toServer, fromServer, handle);
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new LineTransport(toServer, fromServer));
  return { toServer };
}

/** Call a tool and parse its JSON text result. */
async function call(name: string, args: Record<string, unknown> = {}) {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: { text: string }[];
    isError?: boolean;
  };
  return { error: result.isError === true, value: JSON.parse(result.content[0]?.text ?? "null") };
}

const addKpi = {
  type: "widget.add",
  payload: { id: "total", type: "kpi", dataset: "rows", encoding: { value: { field: "revenue" } } },
};

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tauler-mcp-"));
  file = join(dir, "dashboard.json");
  audit = [];
  written = [];
  await writeFile(file, documentText(sample()));
});
afterEach(async () => {
  await client?.close();
  await serving;
  await rm(dir, { recursive: true, force: true });
});

describe("MCP server over stdio framing", () => {
  it("initializes and offers tools, plus data tools only with data access", async () => {
    await connect();
    expect(client.getServerVersion()).toEqual({ name: "tauler", version: "test" });
    expect(client.getServerCapabilities()).toMatchObject({ tools: {}, resources: {}, prompts: {} });
    await client.ping();
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "execute",
      "get_document",
      "inspect_document",
      "list_commands",
      "list_widget_types",
      "redo",
      "replace_document",
      "undo",
    ]);
    const widgets = (await call("list_widget_types")).value.widgets as { type: string }[];
    expect(widgets.map((w) => w.type)).toContain("slicer");
  });

  it("executes atomically, saves the file, and undoes", async () => {
    await connect();
    const dry = await call("execute", { commands: [addKpi], dryRun: true });
    expect(dry.value.changed.widgets.total.type).toBe("kpi");
    expect(JSON.parse(await readFile(file, "utf8")).widgets).toEqual({});

    const done = await call("execute", { commands: [addKpi], expectedRevision: 0 });
    expect(done.value).toMatchObject({ ok: true, revision: 1 });
    expect(JSON.parse(await readFile(file, "utf8")).widgets.total.type).toBe("kpi");

    const broken = await call("execute", {
      commands: [{ type: "dataset.remove", payload: { id: "rows" } }],
    });
    expect([broken.error, broken.value.errors[0].code]).toEqual([true, "REFERENCE_IN_USE"]);

    expect((await call("undo")).value).toMatchObject({ ok: true, revision: 2 });
    expect(JSON.parse(await readFile(file, "utf8")).widgets).toEqual({});
    expect(audit.map((e) => [e.tool, e.ok, e.transport])).toEqual([
      ["execute", true, "stdio"],
      ["execute", true, "stdio"],
      ["execute", false, "stdio"],
      ["undo", true, "stdio"],
    ]);
  });

  it("picks up edits made to the file by others, so stale revisions conflict", async () => {
    await connect();
    const doc = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, documentText({ ...doc, metadata: { title: "Edited elsewhere" } }));
    const stale = await call("execute", { commands: [addKpi], expectedRevision: 0 });
    expect(stale.value.errors[0].code).toBe("REVISION_CONFLICT");
    const fresh = await call("inspect_document");
    expect(fresh.value).toMatchObject({ title: "Edited elsewhere", revision: 1 });
    await call("undo"); // the outside edit is one undoable step
    expect(JSON.parse(await readFile(file, "utf8")).metadata.title).toBe("Sales");
  });

  it("hides tools a policy denies and answers protocol errors", async () => {
    await connect({ policy: { tools: { deny: ["undo", "redo"] } } });
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain("undo");
    await expect(client.callTool({ name: "undo", arguments: {} })).rejects.toThrow(
      /Unknown tool: undo/,
    );
    const invalid = await call("execute", { commands: "nope" });
    expect([invalid.error, invalid.value.errors[0].code]).toEqual([true, "INVALID_ARGUMENTS"]);
  });

  it("serves the document and schemas as resources, and authoring prompts", async () => {
    await connect();
    const uris = (await client.listResources()).resources.map((r) => r.uri).sort();
    expect(uris).toEqual([
      "tauler://document",
      "tauler://schema/commands",
      "tauler://schema/document",
      "tauler://schema/theme",
      "tauler://schema/widgets",
    ]);
    const doc = await client.readResource({ uri: "tauler://document" });
    expect(JSON.parse((doc.contents[0] as { text: string }).text).id).toBe("sales");
    await expect(client.readResource({ uri: "tauler://nothing" })).rejects.toThrow(/not found/);

    const prompts = (await client.listPrompts()).prompts.map((p) => p.name).sort();
    expect(prompts).toEqual(["build_dashboard", "review_dashboard"]);
    const built = await client.getPrompt({
      name: "build_dashboard",
      arguments: { goal: "Revenue by month" },
    });
    const text = (built.messages[0]?.content as { text?: string } | undefined)?.text ?? "";
    expect(text).toContain("Revenue by month");
    await expect(client.getPrompt({ name: "build_dashboard", arguments: {} })).rejects.toThrow(
      /Missing prompt argument: goal/,
    );
  });

  it("drops the document resource and the build prompt when their tools are not offered", async () => {
    await connect({ readOnly: true, policy: { tools: { deny: ["get_document"] } } });
    const uris = (await client.listResources()).resources.map((r) => r.uri);
    expect(uris).not.toContain("tauler://document");
    const prompts = (await client.listPrompts()).prompts.map((p) => p.name);
    expect(prompts).toEqual(["review_dashboard"]);
  });

  it("answers bad lines and unknown methods with JSON-RPC errors, notifications with nothing", async () => {
    const { toServer } = await connect();
    const before = written.length;
    toServer.write("{not json\n");
    toServer.write(`${JSON.stringify({ jsonrpc: "2.0", id: 99, method: "nope/nope" })}\n`);
    toServer.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/whatever" })}\n`);
    await client.ping(); // flushes: answers come in order
    const replies = written.slice(before).map((l) => JSON.parse(l));
    expect(replies[0]).toEqual({
      jsonrpc: "2.0",
      error: { code: -32700, message: expect.any(String) },
    });
    expect(replies[1]).toMatchObject({ id: 99, error: { code: -32601 } });
    expect(replies[2]).toMatchObject({ result: {} }); // the ping: the notification got no answer
    expect(replies).toHaveLength(3);
  });

  it("appends audit entries to a file", async () => {
    const log = join(dir, "audit.jsonl");
    await connect({ audit: auditToFile(log) });
    await call("execute", { commands: [addKpi] });
    await call("execute", { commands: [{ type: "nope", payload: {} }] });
    const lines = (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(lines.map((l) => [l.tool, l.ok])).toEqual([
      ["execute", true],
      ["execute", false],
    ]);
    expect(lines[0]).toMatchObject({ commands: ["widget.add"], revision: 1 });
  });

  describe("with a gateway", () => {
    let gateway: Awaited<ReturnType<typeof createGateway>>;
    let data: DataAccess | undefined;
    beforeAll(async () => {
      gateway = await createGateway({
        adapters: [memoryAdapter],
        connections: {
          main: {
            adapter: "memory",
            config: {
              tables: { sales: [{ revenue: 1 }, { revenue: 2 }, { revenue: 3 }], secret: [] },
            },
          },
        },
      });
      await gateway.listen({ host: "127.0.0.1", port: 0 });
      data = await connectData({
        gateway: `http://127.0.0.1:${(gateway.server.address() as AddressInfo).port}`,
      });
    });
    afterAll(async () => {
      const closing = gateway.close();
      gateway.server.closeAllConnections();
      await closing;
    });

    it("previews datasets with a row limit and describes sources", async () => {
      await connect({
        provider: data?.provider,
        connections: data?.provider.listConnections,
      });
      expect((await call("list_connections")).value).toEqual([
        { ref: "main", adapter: "memory", query: "{table: string}", sources: ["mem"] },
      ]);
      const preview = await call("preview_dataset", { datasetId: "rows", limit: 2 });
      expect(preview.value).toMatchObject({
        ok: true,
        rowCount: 3,
        rows: [{ revenue: 1 }, { revenue: 2 }],
      });
      const described = await call("describe_source", { sourceId: "mem" });
      expect(described.value.collections.map((c: { name: string }) => c.name)).toContain("sales");
      const tooMany = await call("preview_dataset", { datasetId: "rows", limit: 5000 });
      expect(tooMany.error).toBe(true);
    });
  });

  describe("with a data folder", () => {
    it("offers its files as connections, read as they are now, and nothing outside it", async () => {
      const folder = join(dir, "data");
      await mkdir(join(folder, "sub"), { recursive: true });
      await writeFile(join(folder, "sales.csv"), "region,revenue\nNorth,1\n");
      await writeFile(join(folder, "notes.txt"), "no");
      await writeFile(join(folder, "sub", "deep.csv"), "a\n1\n");
      await symlink(join(folder, "sub"), join(folder, "link.csv"), "junction");
      const data = await connectData({ folder });
      await connect({ provider: data?.provider, connections: data?.provider.listConnections });
      expect((await call("list_connections")).value).toEqual([
        { ref: "file:sales.csv", adapter: "csv", sources: [] },
      ]);
      const add = (id: string, connectionRef: string, adapter = "csv") => [
        { type: "source.add", payload: { id, adapter, connectionRef } },
        { type: "dataset.add", payload: { id, source: id, query: {} } },
      ];
      await call("execute", {
        commands: [
          ...add("sales", "file:sales.csv"),
          ...add("outside", "file:../dashboard.json", "json"),
        ],
      });
      const rows = async () => (await call("preview_dataset", { datasetId: "sales" })).value.rows;
      expect(await rows()).toEqual([{ region: "North", revenue: 1 }]);
      await writeFile(join(folder, "sales.csv"), "region,revenue\nSouth,2\n");
      expect(await rows()).toEqual([{ region: "South", revenue: 2 }]);
      const outside = await call("preview_dataset", { datasetId: "outside" });
      expect(outside.value.errors[0].message).toContain('No connection "file:../dashboard.json"');
    });

    it("refuses a folder that holds the gateway config, or that does not exist", async () => {
      const config = join(dir, "gateway.json");
      await writeFile(config, "{}");
      const link = join(dir, "link");
      await symlink(dir, link, "junction");
      const names = [dir, link];
      if (process.platform === "win32") {
        names.push(dir.toLowerCase());
        // The same folder over the network, where this account may use it.
        const share = `\\\\localhost\\${dir[0]}$${dir.slice(2)}`;
        if (existsSync(share)) names.push(share);
      }
      for (const folder of names)
        await expect(connectData({ folder, config })).rejects.toThrow(/outside the --data folder/);
      await expect(
        connectData({ folder: dir, config: join(link, "gateway.json") }),
      ).rejects.toThrow(/outside the --data folder/);
      await expect(connectData({ folder: join(dir, "nope") })).rejects.toThrow(/ENOENT/);
    });
  });

  it("reads files next to a gateway's connections, marks of byte order and size limit included", async () => {
    const folder = join(dir, "data");
    await mkdir(folder);
    await writeFile(join(folder, "bom.json"), '\uFEFF[{"n":1}]');
    await writeFile(join(folder, "big.csv"), "n\n1\n");
    await truncate(join(folder, "big.csv"), JSON_MAX_BYTES + 1);
    const config = join(dir, "gateway.json");
    const main = { adapter: "csv", config: { text: "revenue\n5\n" } };
    await writeFile(
      config,
      JSON.stringify({ auth: { tokens: ["t".repeat(40)] }, connections: { main } }),
    );
    const data = await connectData({ folder, config });
    try {
      await connect({ provider: data?.provider, connections: data?.provider.listConnections });
      const refs = (await call("list_connections")).value.map((c: { ref: string }) => c.ref);
      expect(refs).toEqual(["file:big.csv", "file:bom.json", "main"]);
      await call("execute", {
        commands: ["file:bom.json", "file:big.csv", "main"].flatMap((connectionRef) => {
          const [, id = "main", adapter = "csv"] = connectionRef.split(/[:.]/);
          return [
            { type: "source.add", payload: { id, adapter, connectionRef } },
            { type: "dataset.add", payload: { id, source: id, query: {} } },
          ];
        }),
      });
      const preview = async (datasetId: string) =>
        (await call("preview_dataset", { datasetId })).value;
      expect((await preview("main")).rows).toEqual([{ revenue: 5 }]);
      expect((await preview("bom")).rows).toEqual([{ n: 1 }]);
      expect((await preview("big")).errors[0].message).toContain("over the limit");
    } finally {
      await data?.close();
    }
  });

  it("starts from the command line with --create and --data", async () => {
    const folder = join(dir, "data");
    await mkdir(folder);
    await writeFile(join(folder, "sales.csv"), "n\n1\n");
    const fresh = join(dir, "fresh.json");
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const request = { name: "list_connections", arguments: {} };
    stdin.end(
      `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: request })}\n`,
    );
    const errors: string[] = [];
    const code = await runMcp([fresh, "--create", "--data", folder], {
      stdin,
      stdout,
      stderr: (t) => errors.push(t),
      env: {},
    });
    expect([code, errors]).toEqual([0, []]);
    expect(String(stdout.read())).toContain("file:sales.csv");
    expect(JSON.parse(await readFile(fresh, "utf8")).metadata.title).toBe("fresh");
  });

  it("sends a picture as image content, next to its size", async () => {
    const provider = {
      runDataset: async () => ({ ok: false as const, errors: [] }),
      describeSource: async () => ({ ok: false as const, errors: [] }),
    };
    const picture = async () => ({ data: "AAAA", mimeType: "image/png", width: 12, height: 3 });
    await connect({ provider, picture });
    await call("execute", { commands: [addKpi] });
    const result = await client.callTool({ name: "view_dashboard", arguments: {} });
    expect(result.content).toEqual([
      { type: "text", text: '{"width":12,"height":3}' },
      { type: "image", data: "AAAA", mimeType: "image/png" },
    ]);
  });

  it("refuses a browser that is not there, or one without data to draw", async () => {
    const start = async (...options: string[]) => {
      const errors: string[] = [];
      const code = await runMcp([file, ...options], {
        stdin: new PassThrough().end() as PassThrough,
        stdout: new PassThrough(),
        stderr: (t) => errors.push(t),
        env: {},
      });
      return [code, errors.join("")];
    };
    expect(await start("--data", dir, "--browser", join(dir, "none"))).toEqual([
      2,
      `There is no browser at ${join(dir, "none")}.\n`,
    ]);
    expect(await start("--browser", process.execPath)).toEqual([
      2,
      "--browser needs data to draw: add --data, --gateway or --config.\n",
    ]);
  });

  it("creates an empty dashboard, never over an existing file", async () => {
    await createDocument(file);
    expect(JSON.parse(await readFile(file, "utf8")).id).toBe("sales");
    const fresh = join(dir, "Q3 review.json");
    await createDocument(fresh);
    const opened = await loadDocument(fresh);
    expect(opened.ok && opened.value.dashboard.document.metadata.title).toBe("Q3 review");
  });
});
