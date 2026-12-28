import { createDashboard, parseDashboard } from "@tauler/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { z as z3 } from "zod/v3";
import {
  adapterContractProblems,
  createDataEngine,
  type DataFrame,
  defineAdapter,
  type Field,
  fromRows,
  memoryAdapter,
  queryJsonSchema,
  type StandardSchema,
  starterDocument,
} from "./index.js";

interface ReportQuery {
  report: string;
}

/** What a library other than Zod exports: only the standard part, here also asynchronous. */
const ReportQuery: StandardSchema<ReportQuery> = {
  "~standard": {
    version: 1,
    vendor: "by-hand",
    validate: async (value) =>
      typeof (value as ReportQuery | null)?.report === "string"
        ? { value: { report: (value as ReportQuery).report.trim() } }
        : { issues: [{ message: "Expected a report name", path: [{ key: "report" }] }] },
  },
};

const reports = defineAdapter({
  id: "reports",
  displayName: "Saved reports",
  capabilities: {
    schemaDiscovery: true,
    nativeQueries: false,
    filtering: false,
    aggregation: false,
    pagination: false,
    streaming: false,
  },
  configSchema: z.strictObject({ team: z.string() }),
  querySchema: ReportQuery,
  queryJsonSchema: { type: "object", properties: { report: { type: "string" } } },
  connect: async (config) => config,
  discover: async () => ({
    collections: [
      { name: "Won deals", query: { report: "won" }, fields: [] },
      { name: "won deals!", query: { report: "lost" }, fields: [] },
      { name: "2026", query: { report: "2026" }, fields: [] },
    ],
  }),
  query: async (connection, { report }, { maxRows }) =>
    fromRows(
      [
        { team: connection.team, report },
        { team: connection.team, report },
      ].slice(0, maxRows),
    ),
});

// The example of the guide on adapters: apps/docs/guide/adapters.md shows this region.
// #region adapter
const FIELDS: Field[] = [
  { name: "id", type: "string", nullable: false },
  { name: "opened", type: "date", nullable: false },
  { name: "status", type: "string", nullable: false },
  { name: "hours", type: "number", nullable: true },
];

const ticketsAdapter = defineAdapter({
  id: "tickets",
  displayName: "Ticket system",
  capabilities: {
    schemaDiscovery: true, // it has discover()
    nativeQueries: false,
    filtering: true,
    aggregation: false,
    pagination: false,
    streaming: false,
  },
  // What the host's connection resolver returns. It never comes from a dashboard.
  configSchema: z.strictObject({ baseUrl: z.url(), token: z.string().min(1) }),
  // What a dataset's `query` may say.
  querySchema: z.strictObject({ status: z.enum(["open", "closed"]).optional() }),
  queryGuide: "Without a status a query returns every ticket. Days are in UTC.",
  connect: async (config) => config,
  discover: async () => ({
    collections: [{ name: "tickets", query: {}, fields: FIELDS }],
  }),
  async query({ baseUrl, token }, { status }, { signal, maxRows }): Promise<DataFrame> {
    const url = new URL("tickets", baseUrl);
    url.searchParams.set("limit", String(maxRows));
    if (status) url.searchParams.set("status", status);
    const response = await fetch(url, { signal, headers: { authorization: `Bearer ${token}` } });
    // People see this message: no addresses or credentials in it.
    if (!response.ok) throw new Error(`The ticket system answered ${response.status}.`);
    const rows: Record<string, unknown>[] = await response.json();
    return {
      fields: FIELDS,
      columns: Object.fromEntries(
        FIELDS.map(({ name }) => [name, rows.map((row) => row[name] ?? null)]),
      ),
      rowCount: rows.length,
    };
  },
});
// #endregion adapter

describe("the guide's adapter", () => {
  afterEach(() => void vi.unstubAllGlobals());

  // #region contract
  it("passes the contract", async () => {
    const tickets = [
      { id: "T-1", opened: "2026-04-02", status: "open", hours: 3.5 },
      { id: "T-2", opened: "2026-04-09", status: "closed" },
    ];
    vi.stubGlobal("fetch", async (url: URL) =>
      Response.json(tickets.slice(0, Number(url.searchParams.get("limit")))),
    );
    const problems = await adapterContractProblems(ticketsAdapter, {
      config: { baseUrl: "https://tickets.example.com/api/", token: "test" },
      query: {},
      invalidQuery: { status: "lost" },
    });
    expect(problems).toEqual([]);
  });
  // #endregion contract
});

describe("adapters with any Standard Schema", () => {
  it("pass the contract", async () => {
    expect(
      await adapterContractProblems(reports, {
        config: { team: "north" },
        query: { report: " won " },
        invalidQuery: { report: 1 },
      }),
    ).toEqual([]);
    expect(await adapterContractProblems(reports, { config: {}, query: {} })).toHaveLength(1);
  });

  it("validate queries in the engine and say where one is wrong", async () => {
    const engine = createDataEngine({
      adapters: [reports],
      connections: () => ({ team: "north" }),
    });
    const dash = createDashboard();
    dash.transaction([
      { type: "source.add", payload: { id: "r", adapter: "reports", connectionRef: "r" } },
      { type: "dataset.add", payload: { id: "ok", source: "r", query: { report: " won " } } },
      { type: "dataset.add", payload: { id: "bad", source: "r", query: {} } },
    ]);
    const ok = await engine.runDataset(dash.document, "ok");
    expect(ok.ok && ok.frame.columns.report).toEqual(["won", "won"]);
    const bad = await engine.runDataset(dash.document, "bad");
    expect(!bad.ok && bad.errors).toMatchObject([
      {
        code: "INVALID_QUERY",
        path: "/datasets/bad/query/report",
        message: "Expected a report name",
      },
    ]);
  });

  it("describe their queries to agents", () => {
    expect(queryJsonSchema(memoryAdapter)).toMatchObject({ properties: { table: {} } });
    expect(queryJsonSchema(reports)).toMatchObject({ properties: { report: {} } });
    expect(queryJsonSchema({ querySchema: ReportQuery })).toBeUndefined();
    // Typed as Zod where they are, for hosts that parse with them.
    expect(memoryAdapter.querySchema.parse({ table: "sales" })).toEqual({ table: "sales" });
  });
});

describe("starterDocument", () => {
  it("has a dataset per collection, with valid ids", async () => {
    const description = await reports.discover?.(
      { team: "north" },
      {
        signal: new AbortController().signal,
        maxRows: 10,
      },
    );
    if (!description) throw new Error("no description");
    const doc = starterDocument({ title: "Deals" }, [
      { adapter: "reports", connectionRef: "crm.reports", description },
      { adapter: "reports", connectionRef: "crm.reports", description },
    ]);
    expect(parseDashboard(doc).ok).toBe(true);
    expect(doc.metadata.title).toBe("Deals");
    expect(Object.keys(doc.sources)).toEqual(["crm-reports", "crm-reports-1"]);
    expect(Object.keys(doc.datasets)).toHaveLength(6);
    expect(doc.datasets["Won-deals"]).toMatchObject({
      source: "crm-reports",
      query: { report: "won" },
    });
  });
});

describe("an adapter with Zod 3 schemas", () => {
  const host = defineAdapter({
    id: "host",
    displayName: "Host",
    capabilities: memoryAdapter.capabilities,
    configSchema: z3.object({ tenant: z3.string() }),
    querySchema: z3.object({ table: z3.string().min(1) }),
    // Typed by the schemas, without a cast: `pnpm typecheck` is half of this test.
    connect: async (config) => config.tenant,
    query: async (tenant, { table }) => fromRows([{ tenant, table }]),
  });
  const typed = defineAdapter<{ tenant: string }, { table: string }, string>(host);
  const run = (query: Record<string, string>) =>
    createDataEngine({ adapters: [typed], connections: () => ({ tenant: "acme" }) }).runDataset(
      {
        ...createDashboard({ id: "d", title: "D" }).document,
        sources: { s: { adapter: "host", connectionRef: "c" } },
        datasets: { d: { source: "s", query } },
      },
      "d",
    );

  it("runs a query, and reports one that does not pass", async () => {
    expect(await run({ table: "sales" })).toMatchObject({
      ok: true,
      frame: { columns: { tenant: ["acme"], table: ["sales"] } },
    });
    expect(await run({ table: "" })).toMatchObject({
      ok: false,
      errors: [{ code: "INVALID_QUERY", path: "/datasets/d/query/table" }],
    });
  });
});
