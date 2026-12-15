import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createDashboard } from "@tauler/core";
import { memoryAdapter } from "@tauler/data";
import { createGateway } from "@tauler/gateway";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditToFile,
  connectData,
  createTaulerMcpServer,
  type DataAccess,
  documentText,
  type McpOptions,
  parsePolicy,
} from "./index.js";

let dir: string;
let file: string;
let audit: Record<string, unknown>[];
let client: Client;

function sample() {
  const dash = createDashboard({ id: "sales", title: "Sales" });
  dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "dataset.add", payload: { id: "rows", source: "mem", query: { table: "sales" } } },
  ]);
  return dash.document;
}

async function connect(options: Partial<McpOptions> = {}) {
  const server = await createTaulerMcpServer({
    path: file,
    audit: (e) => audit.push(e),
    ...options,
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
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
  await writeFile(file, documentText(sample()));
});
afterEach(async () => {
  await client?.close();
  await rm(dir, { recursive: true, force: true });
});

describe("MCP server", () => {
  it("offers discovery and editing tools, plus data tools only with data access", async () => {
    await connect();
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "execute",
      "get_document",
      "inspect_document",
      "list_commands",
      "list_widget_types",
      "redo",
      "undo",
    ]);
    const commands = (await call("list_commands")).value as { type: string }[];
    expect(commands.map((c) => c.type)).toContain("variable.add");
    const widgets = (await call("list_widget_types")).value as { type: string }[];
    expect(widgets.map((w) => w.type)).toContain("slicer");
  });

  it("executes atomically, saves the file, and undoes", async () => {
    await connect();
    const dry = await call("execute", { commands: [addKpi], dryRun: true });
    expect(dry.value.document.widgets.total.type).toBe("kpi");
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
    expect(audit.map((e) => [e.tool, e.ok])).toEqual([
      ["execute", true],
      ["execute", true],
      ["execute", false],
      ["undo", true],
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
    // The outside edit is one undoable step.
    await call("undo");
    expect(JSON.parse(await readFile(file, "utf8")).metadata.title).toBe("Sales");
  });

  it("refuses changes in read-only mode but still allows dry runs", async () => {
    await connect({ readOnly: true });
    const refused = await call("execute", { commands: [addKpi] });
    expect([refused.error, refused.value.errors[0].code]).toEqual([true, "READ_ONLY"]);
    expect((await call("execute", { commands: [addKpi], dryRun: true })).error).toBe(false);
    expect((await call("undo")).value.errors[0].code).toBe("READ_ONLY");
  });

  it("applies a policy: hides tools, refuses command types (dry runs too) and their undo", async () => {
    await connect({
      policy: { tools: { deny: ["redo"] }, commands: { allow: ["widget.*", "layout.*"] } },
    });
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain("redo");
    const listed = (await call("list_commands")).value as { type: string }[];
    expect(listed.every((c) => /^(widget|layout)\./.test(c.type))).toBe(true);

    const removeSource = { type: "source.remove", payload: { id: "mem" } };
    for (const dryRun of [true, false]) {
      const refused = await call("execute", { commands: [addKpi, removeSource], dryRun });
      expect(refused.value.errors).toMatchObject([
        { code: "COMMAND_NOT_ALLOWED", path: "/commands/1/type" },
      ]);
    }
    expect((await call("execute", { commands: [addKpi] })).value.ok).toBe(true);
    expect((await call("undo")).value).toMatchObject({ ok: true });

    // An edit made outside the server may contain anything: under a command policy it cannot be
    // undone through the server.
    const doc = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, documentText({ ...doc, sources: {}, datasets: {} }));
    const undo = await call("undo");
    expect(undo.value.errors[0].code).toBe("COMMAND_NOT_ALLOWED");
    expect(JSON.parse(await readFile(file, "utf8")).sources).toEqual({});
    expect(audit.filter((e) => !e.ok).map((e) => [e.tool, e.errors])).toEqual([
      ["execute", ["COMMAND_NOT_ALLOWED"]],
      ["execute", ["COMMAND_NOT_ALLOWED"]],
      ["undo", ["COMMAND_NOT_ALLOWED"]],
    ]);
  });

  it("rejects policies naming unknown tools or command types", () => {
    expect(() => parsePolicy({ tools: { deny: ["exec"] } })).toThrow(/"exec" matches no tool/);
    expect(() => parsePolicy({ commands: { deny: ["sources.*"] } })).toThrow(
      /"sources\.\*" matches no command type/,
    );
    expect(() => parsePolicy({ readonly: true })).toThrow(/Invalid MCP policy/);
    expect(parsePolicy({ commands: { deny: ["source.*", "*"] } })).toBeTruthy();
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

    const prompts = (await client.listPrompts()).prompts.map((p) => p.name).sort();
    expect(prompts).toEqual(["build_dashboard", "review_dashboard"]);
    const built = await client.getPrompt({
      name: "build_dashboard",
      arguments: { goal: "Revenue by month" },
    });
    const text = (built.messages[0]?.content as { text?: string } | undefined)?.text ?? "";
    expect(text).toContain("Revenue by month");
    expect(text).toContain("dryRun: true");
    expect(text).not.toContain("preview_dataset"); // no data access here
  });

  it("drops the build prompt and the document resource when the policy removes their tools", async () => {
    await connect({ readOnly: true, policy: { tools: { deny: ["get_document"] } } });
    const uris = (await client.listResources()).resources.map((r) => r.uri);
    expect(uris).not.toContain("tauler://document");
    const prompts = (await client.listPrompts()).prompts.map((p) => p.name);
    expect(prompts).toEqual(["review_dashboard"]);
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
      await connect({ data });
      const preview = await call("preview_dataset", { datasetId: "rows", limit: 2 });
      expect(preview.value).toMatchObject({
        ok: true,
        rowCount: 3,
        rows: [{ revenue: 1 }, { revenue: 2 }],
      });
      const described = await call("describe_source", { sourceId: "mem" });
      expect(described.value.collections.map((c: { name: string }) => c.name)).toContain("sales");
      const tooMany = await client.callTool({
        name: "preview_dataset",
        arguments: { datasetId: "rows", limit: 5000 },
      });
      expect(tooMany.isError).toBe(true);
    });
  });
});
