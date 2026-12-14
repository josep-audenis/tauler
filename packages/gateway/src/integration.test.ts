import { createDashboard, type DashboardDocument } from "@tauler/core";
import { MongoClient } from "mongodb";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGateway } from "./index.js";

const pgUrl = process.env.TAULER_PG_URL;
const mongoUrl = process.env.TAULER_MONGO_URL;

describe.skipIf(!pgUrl || !mongoUrl)("gateway with PostgreSQL and MongoDB (integration)", () => {
  const tag = `tauler_gw_${process.pid}`;
  const pgAdmin = new pg.Pool({ connectionString: pgUrl });
  // Created in beforeAll: a skipped suite still runs this body, and the URL may be unset.
  let mongo: MongoClient;
  const wrongPassword = (() => {
    const url = new URL(pgUrl ?? "postgres://x@y/z");
    url.password = "definitely-wrong-pw";
    return url.href;
  })();
  let gateway: Awaited<ReturnType<typeof createGateway>>;

  beforeAll(async () => {
    await pgAdmin.query(
      `create table ${tag} as select 'north' as region, 10.5::numeric as revenue union all select 'south', 4`,
    );
    mongo = new MongoClient(mongoUrl ?? "");
    await mongo.connect();
    await mongo
      .db(tag)
      .collection("orders")
      .insertMany([
        { channel: "web", total: 3 },
        { channel: "web", total: 4 },
        { channel: "store", total: 5 },
      ]);
    gateway = await createGateway({
      connections: {
        warehouse: { adapter: "postgres", config: { connectionString: pgUrl } },
        shop: { adapter: "mongodb", config: { uri: mongoUrl, database: tag } },
        broken: { adapter: "postgres", config: { connectionString: wrongPassword } },
      },
    });
  });
  afterAll(async () => {
    await gateway.close();
    await pgAdmin.query(`drop table ${tag}`);
    await pgAdmin.end();
    await mongo.db(tag).dropDatabase();
    await mongo.close();
  });

  function document(): DashboardDocument {
    const d = createDashboard({ title: "Integration" });
    const r = d.transaction([
      {
        type: "source.add",
        payload: { id: "warehouse", adapter: "postgres", connectionRef: "warehouse" },
      },
      { type: "source.add", payload: { id: "shop", adapter: "mongodb", connectionRef: "shop" } },
      {
        type: "source.add",
        payload: { id: "broken", adapter: "postgres", connectionRef: "broken" },
      },
      {
        type: "dataset.add",
        payload: {
          id: "regions",
          source: "warehouse",
          query: { sql: `select region, revenue from ${tag} order by region` },
        },
      },
      {
        type: "dataset.add",
        payload: {
          id: "channels",
          source: "shop",
          query: {
            collection: "orders",
            pipeline: [
              { $group: { _id: "$channel", total: { $sum: "$total" } } },
              { $sort: { _id: 1 } },
            ],
          },
        },
      },
      {
        type: "dataset.add",
        payload: {
          id: "write",
          source: "warehouse",
          query: { sql: `select * from ${tag} for update` },
        },
      },
      {
        type: "dataset.add",
        payload: {
          id: "outStage",
          source: "shop",
          query: { collection: "orders", pipeline: [{ $out: "stolen" }] },
        },
      },
      {
        type: "dataset.add",
        payload: { id: "down", source: "broken", query: { sql: "select 1" } },
      },
    ]);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    return d.document;
  }
  const run = async (datasetId: string) =>
    (
      await gateway.inject({
        method: "POST",
        url: "/v1/datasets/run",
        payload: { document: document(), datasetId },
      })
    ).json();

  it("runs SQL and aggregation pipelines through one HTTP API", async () => {
    expect(await run("regions")).toMatchObject({
      ok: true,
      frame: { columns: { region: ["north", "south"], revenue: [10.5, 4] } },
    });
    expect(await run("channels")).toMatchObject({
      ok: true,
      frame: { columns: { _id: ["store", "web"], total: [5, 7] } },
    });
  });

  it("refuses writes on both databases", async () => {
    expect((await run("write")).errors[0].message).toMatch(/read-only transaction/);
    const out = await run("outStage");
    expect(out.errors[0]).toMatchObject({
      code: "INVALID_QUERY",
      path: "/datasets/outStage/query/pipeline/0/$out",
    });
    expect(await mongo.db(tag).listCollections({ name: "stolen" }).toArray()).toEqual([]);
  });

  it("reports connection failures without leaking the connection string", async () => {
    const res = await gateway.inject({
      method: "POST",
      url: "/v1/datasets/run",
      payload: { document: document(), datasetId: "down" },
    });
    expect(res.json().errors[0].code).toBe("QUERY_FAILED");
    expect(res.body).not.toContain("definitely-wrong-pw");
    expect(res.body).not.toContain(wrongPassword);
  });

  it("discovers tables and collections for editors and agents", async () => {
    const describe = async (sourceId: string) =>
      (
        await gateway.inject({
          method: "POST",
          url: "/v1/sources/describe",
          payload: { document: document(), sourceId },
        })
      ).json();
    const tables = await describe("warehouse");
    expect(
      tables.description.collections.find((c: { name: string }) => c.name === tag)?.fields,
    ).toEqual([
      { name: "region", type: "string", nullable: true },
      { name: "revenue", type: "number", nullable: true },
    ]);
    expect(await describe("shop")).toMatchObject({
      ok: true,
      description: { collections: [{ name: "orders", rowCount: 3 }] },
    });
  });
});
