import { createDashboard } from "@tauler/core";
import { adapterContractProblems, createDataEngine, frameProblems } from "@tauler/data";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { limitedSql, postgresAdapter } from "./index.js";

const url = process.env.TAULER_PG_URL;

it("limits rows in the database and survives trailing semicolons and comments", () => {
  expect(limitedSql("select 1; ", 0)).toBe("select * from (\nselect 1\n) as tauler_query limit $1");
  expect(limitedSql("select $1 -- note", 1)).toContain("-- note\n) as tauler_query limit $2");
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
