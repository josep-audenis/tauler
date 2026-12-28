import { createDashboard, type Transform } from "@tauler/core";
import {
  adapterContractProblems,
  applyTransforms,
  createDataEngine,
  frameProblems,
} from "@tauler/data";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { limitedSql, postgresAdapter, pushDownSql } from "./index.js";

const url = process.env.TAULER_PG_URL;

const CASES: Transform[][] = [
  [
    { type: "filter", field: "qty", operator: "gt", value: 2 },
    { type: "sort", by: [{ field: "qty", order: "desc" }, { field: "id" }] },
  ],
  [
    { type: "filter", field: "region", operator: "neq", value: "north" },
    { type: "sort", by: [{ field: "id" }] },
  ],
  [
    { type: "filter", field: "region", operator: "in", value: ["north", "south"] },
    { type: "select", fields: ["id", "region"] },
    { type: "sort", by: [{ field: "id" }] },
  ],
  [
    { type: "filter", field: "qty", operator: "isNull" },
    { type: "sort", by: [{ field: "id" }] },
  ],
  [
    { type: "sort", by: [{ field: "qty" }, { field: "id" }] },
    { type: "limit", count: 4 },
  ],
  [{ type: "sort", by: [{ field: "qty", order: "desc" }, { field: "id" }] }],
  // Partly pushed: contains, top and calculate run in memory, with everything after them.
  [
    { type: "filter", field: "region", operator: "notNull" },
    { type: "filter", field: "region", operator: "contains", value: "OR" },
    { type: "sort", by: [{ field: "id" }] },
  ],
  [
    {
      type: "aggregate",
      groupBy: ["region"],
      measures: [{ field: "qty", operation: "sum", as: "total" }],
    },
    { type: "top", field: "region", by: "total", count: 2 },
  ],
  [
    { type: "filter", field: "qty", operator: "notNull" },
    { type: "calculate", as: "double", expression: "qty * 2" },
    { type: "sort", by: [{ field: "id" }] },
  ],
  // Not pushed: ranges are made in memory, and a sort or filter after them must stay after them.
  [
    { type: "filter", field: "region", operator: "notNull" },
    {
      type: "bin",
      field: "qty",
      width: 2,
      measures: [{ field: "id", operation: "countDistinct", as: "ids" }],
    },
    { type: "filter", field: "ids", operator: "gt", value: 0 },
    { type: "sort", by: [{ field: "qty_from", order: "desc" }] },
    { type: "limit", count: 2 },
  ],
  // Dates as text, an open limit, numbers; a day without a time is included whole.
  ...(
    [
      { field: "at", operator: "between", value: ["2026-01-02", "2026-01-03"] },
      { field: "at", operator: "between", value: [null, "2026-01-02"] },
      { field: "at", operator: "gte", value: "2026-01-03" },
      { field: "at", operator: "lt", value: "2026-01-03" },
      { field: "qty", operator: "between", value: [3, 5] },
      { field: "region", operator: "in", value: ["north", null] },
      { field: "region", operator: "in", value: [null] },
      { field: "note", operator: "isEmpty" },
      { field: "note", operator: "notEmpty" },
      { field: "qty", operator: "isEmpty" },
    ] as Omit<Extract<Transform, { type: "filter" }>, "type">[]
  ).map((f): Transform[] => [
    { type: "filter", ...f },
    { type: "sort", by: [{ field: "id" }] },
  ]),
];
const ROWS = [
  { id: 1, region: "north", qty: 5, at: "2026-01-01T10:00:00Z", note: "a" },
  { id: 2, region: "south", qty: null, at: "2026-01-02T00:00:00Z", note: "" },
  { id: 3, region: null, qty: 1, at: "2026-01-02T23:59:00Z", note: null },
  { id: 4, region: "east", qty: 3, at: "2026-01-03T00:00:00Z", note: "b" },
  { id: 5, region: "north", qty: 3, at: "2026-01-03T18:30:00Z", note: "" },
  { id: 6, region: "south", qty: 8, at: "2026-01-04T00:00:00Z", note: null },
  { id: 7, region: "north", qty: 5, at: "2026-01-05T12:00:00Z", note: "c" },
];

it("limits rows in the database and survives trailing semicolons and comments", () => {
  expect(limitedSql("select 1; ", 0)).toBe("select * from (\nselect 1\n) as tauler_query limit $1");
  expect(limitedSql("select $1 -- note", 1)).toContain("-- note\n) as tauler_query limit $2");
});

it("pushes leading transforms into parameterized SQL and stops at the first it cannot", () => {
  const { query, consumed } = pushDownSql({ sql: "select * from t where a = $1", params: [1] }, [
    { type: "filter", field: 'we"ird', operator: "eq", value: "x'; drop table t; --" },
    {
      type: "aggregate",
      groupBy: ["g"],
      measures: [
        { operation: "count", as: "n" },
        { field: "v", operation: "sum", as: "total" },
      ],
    },
    { type: "sort", by: [{ field: "n", order: "desc" }] },
    { type: "limit", count: 5 },
    { type: "filter", field: "n", operator: "gt", value: 1 },
  ]);
  expect(consumed).toBe(4);
  expect(query.params).toEqual([1, "x'; drop table t; --", 5]);
  expect(query.sql).toBe(
    'select "g", count(*) as "n", sum("v") as "total" from (\nselect * from t where a = $1\n) as tauler_base\nwhere "we""ird" = $2\ngroup by "g"\norder by "n" desc\nlimit $3',
  );
  // first/last have no SQL equivalent with the same meaning; variable-free objects never become SQL.
  expect(
    pushDownSql({ sql: "select 1", params: [] }, [
      { type: "aggregate", groupBy: [], measures: [{ field: "v", operation: "first", as: "f" }] },
    ]).consumed,
  ).toBe(0);
  expect(
    pushDownSql({ sql: "select 1", params: [] }, [
      { type: "filter", field: "a", operator: "eq", value: { x: 1 } },
    ]).consumed,
  ).toBe(0);
});

it("pushes ranges, lists with an empty item and emptiness as parameters", () => {
  const { query, consumed } = pushDownSql({ sql: "select 1", params: [] }, [
    { type: "filter", field: "d", operator: "between", value: ["2026-01-01", "2026-01-31"] },
    { type: "filter", field: "n", operator: "between", value: [null, 5] },
    { type: "filter", field: "r", operator: "in", value: ["x", null] },
    { type: "filter", field: "r", operator: "in", value: [null] },
    { type: "filter", field: "t", operator: "isEmpty" },
  ]);
  expect(consumed).toBe(5);
  expect(query.params).toEqual(["2026-01-01", "2026-02-01", 5, ["x"]]);
  expect(query.sql).toContain(
    'where "d" >= $1 and "d" < $2 and "n" <= $3 and ("r" = any($4) or "r" is null) and ("r" is null) and ("t" is null or "t"::text = \'\')',
  );
});

describe.skipIf(!url)("postgres (integration, TAULER_PG_URL)", () => {
  const schema = `tauler_test_${process.pid}`;
  const admin = new pg.Pool({ connectionString: url });
  const config = { connectionString: url, statementTimeoutMs: 5_000 };
  let connection: Awaited<ReturnType<typeof postgresAdapter.connect>>;
  const run = (sql: string, maxRows = 1000, signal = new AbortController().signal) =>
    postgresAdapter.query(connection, { sql, params: [] }, { signal, maxRows });

  beforeAll(async () => {
    await admin.query(`create schema ${schema}`);
    await admin.query(`create table ${schema}.kinds (
      i integer, b bigint, n numeric(10,2), f boolean, d date, ts timestamptz, j jsonb, a int[], t text)`);
    await admin.query(`insert into ${schema}.kinds values
      (1, 9007199254740991, 12.50, true, '2026-03-01', '2026-03-01 10:00:00+00', '{"k":1}', '{1,2}', 'x'),
      (2, 2, 0.5, false, '2026-03-02', '2026-03-02 11:30:00+02', '[1]', '{}', null)`);
    connection = await postgresAdapter.connect(postgresAdapter.configSchema.parse(config), {
      signal: new AbortController().signal,
    });
  });
  afterAll(async () => {
    await postgresAdapter.disconnect?.(connection);
    await admin.query(`drop schema ${schema} cascade`);
    await admin.end();
  });

  it("gives the same rows with push-down as fully in memory", async () => {
    await admin.query(
      `create table ${schema}.items (id integer, region text, qty integer, at timestamptz, note text)`,
    );
    for (const r of ROWS)
      await admin.query(`insert into ${schema}.items values ($1, $2, $3, $4, $5)`, [
        r.id,
        r.region,
        r.qty,
        r.at,
        r.note,
      ]);
    const base = postgresAdapter.querySchema.parse({ sql: `select * from ${schema}.items` });
    const signal = new AbortController().signal;
    for (const transforms of CASES) {
      const memory = applyTransforms(
        await postgresAdapter.query(connection, base, { signal, maxRows: 100 }),
        transforms,
      );
      const pushed = pushDownSql(base, transforms);
      expect(pushed.consumed).toBeGreaterThan(0);
      const frame = applyTransforms(
        await postgresAdapter.query(connection, pushed.query, { signal, maxRows: 100 }),
        transforms.slice(pushed.consumed),
      );
      expect(frame.columns, JSON.stringify(transforms)).toEqual(memory.columns);
    }
    const agg = (q: typeof base) => postgresAdapter.query(connection, q, { signal, maxRows: 100 });
    const groups: Transform[] = [
      {
        type: "aggregate",
        groupBy: ["region"],
        measures: [
          { operation: "count", as: "n" },
          { field: "qty", operation: "sum", as: "total" },
          { field: "qty", operation: "max", as: "top" },
          { field: "qty", operation: "countDistinct", as: "kinds" },
        ],
      },
      { type: "sort", by: [{ field: "region" }] },
    ];
    const pushed = pushDownSql(base, groups);
    expect(pushed.consumed).toBe(2);
    expect((await agg(pushed.query)).columns).toEqual(
      applyTransforms(await agg(base), groups).columns,
    );
  });

  it("conforms to the adapter contract", async () => {
    expect(
      await adapterContractProblems(postgresAdapter, {
        config,
        query: { sql: `select * from ${schema}.kinds` },
        invalidQuery: { sql: "" },
      }),
    ).toEqual([]);
  });

  it("maps PostgreSQL types to logical types and JSON values", async () => {
    const frame = await run(`select * from ${schema}.kinds order by i`);
    expect(frameProblems(frame)).toEqual([]);
    expect(Object.fromEntries(frame.fields.map((f) => [f.name, f.type]))).toEqual({
      i: "integer",
      b: "integer",
      n: "number",
      f: "boolean",
      d: "date",
      ts: "timestamp",
      j: "json",
      a: "json",
      t: "string",
    });
    expect(frame.columns.n).toEqual([12.5, 0.5]);
    expect(frame.columns.d).toEqual(["2026-03-01", "2026-03-02"]);
    expect(new Date(String(frame.columns.ts?.[1])).toISOString()).toBe("2026-03-02T09:30:00.000Z");
    expect(frame.columns.j).toEqual([{ k: 1 }, [1]]);
    expect(frame.fields.find((f) => f.name === "t")?.nullable).toBe(true);
  });

  it("pushes the row limit into the database and uses parameters", async () => {
    const frame = await postgresAdapter.query(
      connection,
      { sql: "select g from generate_series(1, $1::int) g", params: [100_000] },
      { signal: new AbortController().signal, maxRows: 10 },
    );
    expect(frame.rowCount).toBe(10);
  });

  it.each([
    [`insert into ${"$S"}.kinds (i) values (3)`, /syntax error/],
    [`select 1; drop table ${"$S"}.kinds`, /syntax error|multiple commands/],
    [`with x as (delete from ${"$S"}.kinds returning *) select * from x`, /data-modifying/],
    [`select * from ${"$S"}.kinds for update`, /read-only transaction/],
    ["select set_config('statement_timeout', '0', false)", /./],
  ])("refuses writes: %s", async (sql, error) => {
    const query = run(sql.replaceAll("$S", schema));
    if (sql.startsWith("select set_config")) {
      await query; // allowed, but scoped to the rolled-back transaction: nothing leaks to the pool.
      const after = await run("select current_setting('statement_timeout') as s");
      expect(after.columns.s).toEqual(["5s"]);
    } else await expect(query).rejects.toThrow(error);
    const rows = await admin.query(`select count(*)::int as c from ${schema}.kinds`);
    expect(rows.rows[0].c).toBe(2);
  });

  it("cancels the query on the server when the signal aborts", async () => {
    const controller = new AbortController();
    const started = Date.now();
    setTimeout(() => controller.abort(new Error("stop")), 200);
    await expect(run("select pg_sleep(10)", 10, controller.signal)).rejects.toThrow("stop");
    expect(Date.now() - started).toBeLessThan(3_000);
    await new Promise((r) => setTimeout(r, 300));
    const active = await admin.query(
      "select count(*)::int as c from pg_stat_activity where query like 'select * from (%pg_sleep(10)%' and state = 'active'",
    );
    expect(active.rows[0].c).toBe(0);
  });

  it("enforces the statement timeout on the server", async () => {
    const short = await postgresAdapter.connect(
      postgresAdapter.configSchema.parse({ connectionString: url, statementTimeoutMs: 200 }),
      { signal: new AbortController().signal },
    );
    try {
      await expect(
        postgresAdapter.query(
          short,
          { sql: "select pg_sleep(2)", params: [] },
          { signal: new AbortController().signal, maxRows: 1 },
        ),
      ).rejects.toThrow(/statement timeout/);
    } finally {
      await postgresAdapter.disconnect?.(short);
    }
  });

  it("discovers tables with ready-to-run queries", async () => {
    const description = await postgresAdapter.discover?.(connection, {
      signal: new AbortController().signal,
      maxRows: 10,
    });
    const kinds = description?.collections.find((c) => c.name === `${schema}.kinds`);
    expect(kinds?.query).toEqual({ sql: `select * from "${schema}"."kinds"` });
    expect(kinds?.fields.find((f) => f.name === "b")).toEqual({
      name: "b",
      type: "integer",
      nullable: true,
    });
  });

  it("takes report variables as parameters, with null meaning no filter", async () => {
    const engine = createDataEngine({ adapters: [postgresAdapter], connections: () => config });
    const d = createDashboard({ title: "t" });
    d.transaction([
      { type: "source.add", payload: { id: "db", adapter: "postgres", connectionRef: "db" } },
      { type: "variable.add", payload: { id: "ids", type: "number", multiple: true } },
      {
        type: "dataset.add",
        payload: {
          id: "k",
          source: "db",
          query: {
            sql: `select i from ${schema}.kinds where ($1::int[] is null or i = any($1)) order by i`,
            params: [{ $var: "ids" }],
          },
        },
      },
    ]);
    const all = await engine.runDataset(d.document, "k");
    const one = await engine.runDataset(d.document, "k", { variables: { ids: [2] } });
    expect(one).toMatchObject({ ok: true });
    expect([all.ok && all.frame.columns.i, one.ok && one.frame.columns.i]).toEqual([[1, 2], [2]]);
    await engine.dispose();
  });

  it("reports truncation through the engine", async () => {
    const engine = createDataEngine({
      adapters: [postgresAdapter],
      connections: () => config,
      maxRows: 5,
    });
    const d = createDashboard({ title: "t" });
    d.transaction([
      { type: "source.add", payload: { id: "db", adapter: "postgres", connectionRef: "db" } },
      {
        type: "dataset.add",
        payload: { id: "g", source: "db", query: { sql: "select generate_series(1, 50) as n" } },
      },
    ]);
    const result = await engine.runDataset(d.document, "g");
    expect(result.ok && [result.frame.rowCount, result.truncated]).toEqual([5, true]);
    await engine.dispose();
  });
});
