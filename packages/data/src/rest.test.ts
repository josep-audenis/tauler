import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createDashboard } from "@tauler/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adapterContractProblems,
  createDataEngine,
  createHttpProvider,
  csvAdapter,
  frameProblems,
  jsonAdapter,
  memoryAdapter,
  restAdapter,
  restUrl,
} from "./index.js";

let server: Server;
let base = "";
beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/api/orders") {
      res.setHeader("content-type", "application/json");
      const region = url.searchParams.get("region");
      const items = [
        { id: 1, region: "north", total: 10.5 },
        { id: 2, region: "south", total: 20 },
        { id: 3, region: "north", total: 7 },
      ].filter((o) => !region || o.region === region);
      res.end(JSON.stringify({ data: { items }, auth: req.headers.authorization ?? null }));
    } else if (url.pathname === "/api/redirect") {
      res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data" }).end();
    } else res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("restUrl (SSRF boundary)", () => {
  it("keeps paths under the base URL", () => {
    expect(restUrl("https://api.example.com/v1", "orders", { page: 2 }).href).toBe(
      "https://api.example.com/v1/orders?page=2",
    );
    expect(restUrl("https://api.example.com/v1/", "/orders/7").href).toBe(
      "https://api.example.com/v1/orders/7",
    );
  });

  it.each([
    "../admin",
    "%2e%2e/admin",
    "orders/../../admin",
    "https://evil.example/x",
    "http://169.254.169.254/latest",
  ])("rejects %s", (path) => {
    expect(() => restUrl("https://api.example.com/v1", path)).toThrow(
      /leaves the configured base URL/,
    );
  });

  it.each(["//evil.example/x", "\\\\evil.example/x", "@evil.example/x"])(
    "keeps %s on the base origin",
    (path) => {
      const url = restUrl("https://api.example.com/v1", path);
      expect([url.origin, url.pathname.startsWith("/v1/")]).toEqual([
        "https://api.example.com",
        true,
      ]);
    },
  );
});

describe("rest adapter", () => {
  const engine = (extra: Record<string, string> = {}) =>
    createDataEngine({
      adapters: [restAdapter],
      connections: () => ({ baseUrl: base, headers: { authorization: "Bearer secret", ...extra } }),
    });
  const doc = (query: unknown) => {
    const d = createDashboard({ title: "t" });
    const r = d.transaction([
      { type: "source.add", payload: { id: "api", adapter: "rest", connectionRef: "api" } },
      { type: "dataset.add", payload: { id: "orders", source: "api", query: query as never } },
    ]);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    return d.document;
  };

  it("fetches a path with params, selects the records and sends configured headers", async () => {
    const result = await engine().runDataset(
      doc({ path: "orders", params: { region: "north" }, select: "data.items" }),
      "orders",
    );
    expect(result.ok && result.frame.columns.id).toEqual([1, 3]);
  });

  it("refuses redirects and paths outside the base URL", async () => {
    const redirect = await engine().runDataset(doc({ path: "redirect" }), "orders");
    expect(!redirect.ok && redirect.errors[0]?.code).toBe("QUERY_FAILED");
    const outside = await engine().runDataset(doc({ path: "../secret" }), "orders");
    expect(!outside.ok && outside.errors[0]?.message).toMatch(/leaves the configured base URL/);
  });
});

describe("adapter contract", () => {
  it.each([
    [
      "memory",
      memoryAdapter,
      { tables: { t: [{ a: 1 }, { a: 2 }] } },
      { table: "t" },
      { table: 5 },
    ],
    ["json", jsonAdapter, { data: [{ a: 1 }, { a: 2 }] }, {}, { path: 5 }],
    ["csv", csvAdapter, { text: "a,b\n1,x\n2,y\n" }, {}, { nope: 1 }],
  ] as const)("%s conforms", async (_name, adapter, config, query, invalidQuery) => {
    expect(await adapterContractProblems(adapter, { config, query, invalidQuery })).toEqual([]);
  });

  it("rest conforms", async () => {
    expect(
      await adapterContractProblems(restAdapter, {
        config: { baseUrl: base },
        query: { path: "orders", select: "data.items" },
        invalidQuery: { path: 5 },
      }),
    ).toEqual([]);
  });

  it("flags malformed frames", () => {
    expect(
      frameProblems({
        fields: [{ name: "a", type: "integer", nullable: false }],
        columns: { a: [1, null], b: [] },
        rowCount: 2,
      }),
    ).toEqual(['field "a" is not nullable but has nulls', 'column "b" has no field']);
  });
});

describe("createHttpProvider", () => {
  const document = createDashboard({ title: "t" }).document;

  it("posts the document and returns the gateway's result as is", async () => {
    let seen: { url: string; body: unknown; auth: string | null } | undefined;
    const provider = createHttpProvider({
      url: "https://gw.example/",
      headers: async () => ({ authorization: "Bearer t" }),
      fetch: async (input, init) => {
        seen = {
          url: String(input),
          body: JSON.parse(String(init?.body)),
          auth: new Headers(init?.headers).get("authorization"),
        };
        return Response.json(
          {
            ok: false,
            errors: [{ code: "UNKNOWN_DATASET", message: "m", path: "", severity: "error" }],
          },
          { status: 400 },
        );
      },
    });
    const result = await provider.runDataset(document, "x");
    expect(seen).toEqual({
      url: "https://gw.example/v1/datasets/run",
      body: { document, datasetId: "x" },
      auth: "Bearer t",
    });
    expect(!result.ok && result.errors[0]?.code).toBe("UNKNOWN_DATASET");
  });

  it("maps network failures and non-Tauler responses to structured errors", async () => {
    const down = createHttpProvider({
      url: "https://gw.example",
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(await down.runDataset(document, "x")).toMatchObject({
      ok: false,
      errors: [{ code: "GATEWAY_UNAVAILABLE" }],
    });
    const proxy = createHttpProvider({
      url: "https://gw.example",
      fetch: async () => new Response("<html>", { status: 502 }),
    });
    expect(await proxy.describeSource(document, "s")).toMatchObject({
      ok: false,
      errors: [{ code: "GATEWAY_ERROR" }],
    });
  });
});
