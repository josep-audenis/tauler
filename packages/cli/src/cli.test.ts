import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDashboard } from "@tauler/core";
import { memoryAdapter } from "@tauler/data";
import { createGateway } from "@tauler/gateway";
import { documentText } from "@tauler/mcp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EXIT, type Io, parseVars, run } from "./index.js";

let dir: string;
let file: string;

function sample() {
  const dash = createDashboard({ id: "sales", title: "Sales" });
  dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "variable.add", payload: { id: "region", type: "string" } },
    {
      type: "dataset.add",
      payload: {
        id: "rows",
        source: "mem",
        query: { table: "sales" },
        transforms: [
          { type: "filter", field: "region", operator: "eq", value: { $var: "region" } },
        ],
      },
    },
    {
      type: "widget.add",
      payload: {
        id: "total",
        type: "kpi",
        dataset: "rows",
        encoding: { value: { field: "revenue" } },
      },
    },
  ]);
  return dash.document;
}

/** Capture what the CLI prints. */
function capture(stdin = "") {
  const io = { out: "", err: "" };
  const fake: Io = {
    stdout: (t) => {
      io.out += t;
    },
    stderr: (t) => {
      io.err += t;
    },
    stdin: async () => stdin,
    env: {},
  };
  return { io, fake };
}

async function cli(args: string[], stdin?: string) {
  const { io, fake } = capture(stdin);
  const code = await run(args, fake);
  return { code, ...io, json: () => JSON.parse(io.out) };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tauler-cli-"));
  file = join(dir, "dashboard.json");
  await writeFile(file, documentText(sample()));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("validate and inspect", () => {
  it("reports valid documents, invalid ones and missing files with distinct exit codes", async () => {
    expect((await cli(["validate", file])).code).toBe(EXIT.ok);
    await writeFile(
      join(dir, "bad.json"),
      JSON.stringify({ ...sample(), widgets: { x: { type: "kpi", dataset: "nope" } } }),
    );
    const bad = await cli(["validate", join(dir, "bad.json"), "--json"]);
    expect([bad.code, bad.json().errors.map((e: { code: string }) => e.code)]).toEqual([
      EXIT.invalid,
      expect.arrayContaining(["UNKNOWN_DATASET"]),
    ]);
    expect((await cli(["validate", join(dir, "missing.json")])).code).toBe(EXIT.usage);
    expect((await cli(["frobnicate", file])).code).toBe(EXIT.usage);
  });

  it("summarizes dependencies for agents", async () => {
    const { code, json } = await cli(["inspect", file, "--json"]);
    expect(code).toBe(EXIT.ok);
    expect(json()).toMatchObject({
      title: "Sales",
      hash: expect.stringMatching(/^[0-9a-f]{64}$/),
      datasets: { rows: { source: "mem", variables: ["region"], usedBy: ["total"] } },
      widgets: { total: { type: "kpi", dataset: "rows" } },
    });
  });
});

describe("apply", () => {
  const rename = JSON.stringify([
    { type: "dashboard.updateMetadata", payload: { title: "Renamed" } },
  ]);

  it("applies commands from stdin and writes the file atomically", async () => {
    const before = await readFile(file, "utf8");
    const dry = await cli(["apply", file, "-", "--dry-run", "--json"], rename);
    expect([dry.code, dry.json().document.metadata.title]).toEqual([EXIT.ok, "Renamed"]);
    expect(await readFile(file, "utf8")).toBe(before);

    const applied = await cli(["apply", file, "-", "--json"], rename);
    expect(applied.code).toBe(EXIT.ok);
    expect(JSON.parse(await readFile(file, "utf8")).metadata.title).toBe("Renamed");
  });

  it("changes nothing when a command fails or the file moved on", async () => {
    const before = await readFile(file, "utf8");
    const broken = JSON.stringify([
      { type: "dashboard.updateMetadata", payload: { title: "Renamed" } },
      { type: "dataset.remove", payload: { id: "rows" } },
    ]);
    const failed = await cli(["apply", file, "-", "--json"], broken);
    expect([failed.code, failed.json().errors[0].code]).toEqual([EXIT.invalid, "REFERENCE_IN_USE"]);
    expect(await readFile(file, "utf8")).toBe(before);

    const stale = await cli(
      ["apply", file, "-", "--expected-hash", "0".repeat(64), "--json"],
      rename,
    );
    expect([stale.code, stale.json().errors[0].code]).toEqual([EXIT.invalid, "REVISION_CONFLICT"]);
    const { hash } = (await cli(["inspect", file, "--json"])).json();
    expect((await cli(["apply", file, "-", "--expected-hash", hash], rename)).code).toBe(EXIT.ok);
  });
});

describe("schema", () => {
  it("prints command payload schemas agents can write against", async () => {
    const { code, json } = await cli(["schema", "commands"]);
    expect(code).toBe(EXIT.ok);
    const pageAdd = json().find((c: { type: string }) => c.type === "page.add");
    expect(pageAdd.payload).toMatchObject({ type: "object", required: ["title"] });
  });
});

describe("query through a gateway", () => {
  let gateway: Awaited<ReturnType<typeof createGateway>>;
  let url: string;
  beforeAll(async () => {
    gateway = await createGateway({
      adapters: [memoryAdapter],
      connections: {
        main: {
          adapter: "memory",
          config: {
            tables: {
              sales: [
                { region: "north", revenue: 10 },
                { region: "south", revenue: 5 },
              ],
            },
          },
        },
      },
    });
    await gateway.listen({ host: "127.0.0.1", port: 0 });
    url = `http://127.0.0.1:${(gateway.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    const closing = gateway.close();
    gateway.server.closeAllConnections();
    await closing;
  });

  it("previews rows with variables and reports query failures with exit code 3", async () => {
    const south = await cli([
      "query",
      file,
      "rows",
      "--gateway",
      url,
      "--var",
      "region=south",
      "--json",
    ]);
    expect([south.code, south.json().rows]).toEqual([EXIT.ok, [{ region: "south", revenue: 5 }]]);
    const table = await cli(["query", file, "rows", "--gateway", url]);
    expect(table.out).toContain("2 of 2 rows");
    const missing = await cli(["query", file, "nope", "--gateway", url, "--json"]);
    expect([missing.code, missing.json().errors[0].code]).toEqual([EXIT.data, "UNKNOWN_DATASET"]);
    expect((await cli(["query", file, "rows"])).code).toBe(EXIT.usage);
  });

  it("parses --var values as JSON when possible", () => {
    expect(parseVars(["a=1", 'b=["x"]', "c=text", "d=a=b"])).toEqual({
      a: 1,
      b: ["x"],
      c: "text",
      d: "a=b",
    });
    expect(() => parseVars(["novalue"])).toThrow(/name=value/);
  });
});
