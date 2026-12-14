import type { AddressInfo } from "node:net";
import { createDashboard, type DashboardDocument } from "@tauler/core";
import { createHttpProvider, defineAdapter, memoryAdapter } from "@tauler/data";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  bearerAuth,
  createGateway,
  type GatewayOptions,
  parseGatewayConfig,
  resolveEnv,
} from "./index.js";

const SECRET = "s3cr3t-password";

/** Fails with the credential in its message, the way real drivers sometimes do. */
let aborted = false;
const leakyAdapter = defineAdapter({
  id: "leaky",
  displayName: "Leaky",
  capabilities: {
    schemaDiscovery: false,
    nativeQueries: true,
    filtering: false,
    aggregation: false,
    pagination: false,
    streaming: false,
  },
  configSchema: z.strictObject({ url: z.string() }),
  querySchema: z.strictObject({ mode: z.enum(["fail", "hang"]) }),
  async connect(config) {
    return config;
  },
  async query(config, { mode }, { signal }) {
    if (mode === "fail") throw new Error(`could not connect to ${config.url}`);
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => {
        aborted = true;
        reject(signal.reason);
      }),
    );
  },
});

const connections = {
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
  leaky: { adapter: "leaky", config: { url: `postgres://admin:${SECRET}@db.internal:5432/x` } },
};

function doc(
  adapter = "memory",
  connectionRef = "main",
  query: unknown = { table: "sales" },
): DashboardDocument {
  const d = createDashboard({ title: "t" });
  const r = d.transaction([
    { type: "source.add", payload: { id: "src", adapter, connectionRef } },
    { type: "dataset.add", payload: { id: "ds", source: "src", query: query as never } },
  ]);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return d.document;
}

let app: FastifyInstance | undefined;
afterEach(async () => {
  const closing = app?.close();
  // The HTTP client may leave an unused socket open; Node would wait for its headers timeout.
  app?.server.closeAllConnections();
  await closing;
  app = undefined;
});
const start = async (options: Partial<GatewayOptions> = {}) => {
  app = await createGateway({ connections, adapters: [memoryAdapter, leakyAdapter], ...options });
  return app;
};
const run = (gw: FastifyInstance, body: unknown, headers: Record<string, string> = {}) =>
  gw.inject({ method: "POST", url: "/v1/datasets/run", payload: body as object, headers });

describe("gateway", () => {
  it("runs a dataset against a configured connection", async () => {
    const res = await run(await start(), { document: doc(), datasetId: "ds" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      ok: true,
      truncated: false,
      frame: { rowCount: 2, columns: { revenue: [10, 5] } },
    });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("passes report variables to the engine and validates them", async () => {
    const gw = await start();
    const d = createDashboard({ title: "t" });
    d.transaction([
      { type: "source.add", payload: { id: "src", adapter: "memory", connectionRef: "main" } },
      { type: "variable.add", payload: { id: "region", type: "string" } },
      {
        type: "dataset.add",
        payload: {
          id: "ds",
          source: "src",
          query: { table: "sales" },
          transforms: [
            { type: "filter", field: "region", operator: "eq", value: { $var: "region" } },
          ],
        },
      },
    ]);
    const south = await run(gw, {
      document: d.document,
      datasetId: "ds",
      variables: { region: "south" },
    });
    expect(south.json().frame.columns.revenue).toEqual([5]);
    const bad = await run(gw, { document: d.document, datasetId: "ds", variables: { region: 5 } });
    expect([bad.statusCode, bad.json().errors[0].code]).toEqual([422, "INVALID_VARIABLE_VALUE"]);
  });

  it("only uses connections it was configured with, for their own adapter", async () => {
    const gw = await start();
    const unknown = await run(gw, { document: doc("memory", "other"), datasetId: "ds" });
    expect(unknown.json().errors[0]).toMatchObject({
      code: "UNKNOWN_CONNECTION",
      path: "/sources/src/connectionRef",
      details: { availableConnections: ["main", "leaky"] },
    });
    const mismatch = await run(gw, {
      document: doc("leaky", "main", { mode: "fail" }),
      datasetId: "ds",
    });
    expect(mismatch.json().errors[0]).toMatchObject({
      code: "CONNECTION_ADAPTER_MISMATCH",
      details: { expectedAdapter: "memory" },
    });
  });

  it("validates the request and the document with structured errors", async () => {
    const gw = await start();
    expect((await run(gw, { nope: 1 })).json().errors[0].code).toBe("INVALID_REQUEST");
    const bad = await run(gw, { document: { schemaVersion: 1, id: "x" }, datasetId: "ds" });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().errors[0].path).toMatch(/^\/document/);
    const missing = await run(gw, { document: doc(), datasetId: "nope" });
    expect([missing.statusCode, missing.json().errors[0].code]).toEqual([404, "UNKNOWN_DATASET"]);
    const notJson = await gw.inject({
      method: "POST",
      url: "/v1/datasets/run",
      payload: "{",
      headers: { "content-type": "application/json" },
    });
    expect([notJson.statusCode, notJson.json().ok]).toEqual([400, false]);
    const big = await gw.inject({
      method: "POST",
      url: "/v1/datasets/run",
      payload: { document: "x".repeat(1_100_000), datasetId: "ds" },
    });
    expect(big.statusCode).toBe(413);
  });

  it("never returns credentials: errors are redacted and capabilities omit configs", async () => {
    const gw = await start();
    const res = await run(gw, {
      document: doc("leaky", "leaky", { mode: "fail" }),
      datasetId: "ds",
    });
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain(SECRET);
    expect(res.body).not.toContain("admin:");
    expect(res.json().errors[0].message).toContain("[redacted]");
    const caps = await gw.inject("/v1/capabilities");
    expect(caps.body).not.toContain(SECRET);
    expect(caps.json()).toMatchObject({
      ok: true,
      connections: [
        { ref: "main", adapter: "memory" },
        { ref: "leaky", adapter: "leaky" },
      ],
    });
    expect(caps.json().adapters[0].querySchema.properties.table).toBeDefined();
  });

  it("refuses to start with invalid connections, without echoing their values", async () => {
    await expect(
      createGateway({
        connections: { x: { adapter: "leaky", config: { url: 5, password: SECRET } } },
        adapters: [leakyAdapter],
      }),
    ).rejects.toThrow(/connection "x": url: .*\n.*connection "x": \(config\)|connection "x"/);
    await expect(
      createGateway({
        connections: { x: { adapter: "nope", config: {} } },
        adapters: [leakyAdapter],
      }),
    ).rejects.toThrow(/unknown adapter "nope"/);
    await createGateway({
      connections: { x: { adapter: "leaky", config: { url: SECRET, extra: SECRET } } },
      adapters: [leakyAdapter],
    }).catch((e: Error) => expect(e.message).not.toContain(SECRET));
  });

  it("authorizes with bearer tokens and per-connection rules", async () => {
    const token = "t".repeat(32);
    const tokens = bearerAuth([token]);
    const gw = await start({
      authorize: async (request, action) =>
        (await tokens(request, action)) &&
        !(action.type === "run" && action.connectionRef === "leaky"),
    });
    const body = { document: doc(), datasetId: "ds" };
    expect((await run(gw, body)).statusCode).toBe(401);
    expect((await run(gw, body, { authorization: "Bearer wrong" })).statusCode).toBe(403);
    expect((await run(gw, body, { authorization: `Bearer ${token}` })).statusCode).toBe(200);
    const denied = await run(
      gw,
      { document: doc("leaky", "leaky", { mode: "fail" }), datasetId: "ds" },
      { authorization: `Bearer ${token}` },
    );
    expect(denied.json().errors[0].code).toBe("FORBIDDEN");
    expect((await gw.inject("/v1/capabilities")).statusCode).toBe(401);
    expect((await gw.inject("/v1/health")).statusCode).toBe(200);
  });

  it("answers CORS preflights only for configured origins", async () => {
    const gw = await start({ corsOrigins: ["https://app.example"] });
    const ok = await gw.inject({
      method: "OPTIONS",
      url: "/v1/datasets/run",
      headers: { origin: "https://app.example" },
    });
    expect([ok.statusCode, ok.headers["access-control-allow-origin"]]).toEqual([
      204,
      "https://app.example",
    ]);
    const other = await gw.inject({
      method: "OPTIONS",
      url: "/v1/datasets/run",
      headers: { origin: "https://evil.example" },
    });
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("serves the DatasetProvider protocol to createHttpProvider and aborts when the client leaves", async () => {
    const gw = await start();
    await gw.listen({ port: 0, host: "127.0.0.1" });
    const provider = createHttpProvider({
      url: `http://127.0.0.1:${(gw.server.address() as AddressInfo).port}`,
    });
    const result = await provider.runDataset(doc(), "ds");
    expect(result.ok && result.frame.columns.region).toEqual(["north", "south"]);
    const described = await provider.describeSource(doc(), "src");
    expect(described).toMatchObject({
      ok: true,
      description: { collections: [{ name: "sales", query: { table: "sales" } }] },
    });

    aborted = false;
    const controller = new AbortController();
    const pending = provider.runDataset(doc("leaky", "leaky", { mode: "hang" }), "ds", {
      signal: controller.signal,
    });
    await new Promise((r) => setTimeout(r, 100));
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, errors: [{ code: "QUERY_CANCELLED" }] });
    await expect.poll(() => aborted).toBe(true);
  });
});

describe("gateway config", () => {
  const base = {
    auth: { tokens: ["x".repeat(16)] },
    connections: { db: { adapter: "postgres", config: { connectionString: { $env: "PG_URL" } } } },
  };

  it("reads secrets from the environment", () => {
    const config = parseGatewayConfig(base, { PG_URL: "postgres://u:p@h/d" });
    expect(config.connections.db?.config).toEqual({ connectionString: "postgres://u:p@h/d" });
    expect([config.host, config.port]).toEqual(["127.0.0.1", 4280]);
    expect(() => parseGatewayConfig(base, {})).toThrow(
      "/connections/db/config/connectionString: environment variable PG_URL is not set.",
    );
    expect(resolveEnv([{ $env: "A" }, { a: 1 }], { A: "x" })).toEqual(["x", { a: 1 }]);
  });

  it("requires auth unless listening on loopback", () => {
    expect(() => parseGatewayConfig({ ...base, auth: "none" }, { PG_URL: "x" })).not.toThrow();
    expect(() =>
      parseGatewayConfig({ ...base, auth: "none", host: "0.0.0.0" }, { PG_URL: "x" }),
    ).toThrow(/only allowed on a loopback host/);
    expect(() =>
      parseGatewayConfig({ ...base, auth: { tokens: ["short"] } }, { PG_URL: "x" }),
    ).toThrow(/auth/);
  });
});
