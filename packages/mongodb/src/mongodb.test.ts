import { adapterContractProblems, frameProblems } from "@tauler/data";
import { Decimal128, Long, MongoClient, ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forbiddenOperator, mongodbAdapter, plain } from "./index.js";

const uri = process.env.TAULER_MONGO_URL;

describe("query validation (no server)", () => {
  it.each([
    [[{ $out: "copy" }], "/0/$out"],
    [[{ $merge: { into: "copy" } }], "/0/$merge"],
    [[{ $match: { $where: "sleep(1000)" } }], "/0/$match/$where"],
    [[{ $group: { _id: null, x: { $accumulator: {} } } }], "/0/$group/x/$accumulator"],
    [
      [{ $project: { y: { $function: { body: "", args: [], lang: "js" } } } }],
      "/0/$project/y/$function",
    ],
  ])("blocks %j", (pipeline, path) => {
    expect(forbiddenOperator(pipeline)).toBe(path);
    const parsed = mongodbAdapter.querySchema.safeParse({ collection: "orders", pipeline });
    expect(parsed.success).toBe(false);
  });

  it("accepts read pipelines and refuses system collections", () => {
    expect(
      mongodbAdapter.querySchema.safeParse({
        collection: "orders",
        pipeline: [
          { $match: { a: 1 } },
          { $lookup: { from: "x", localField: "a", foreignField: "b", as: "c" } },
        ],
      }).success,
    ).toBe(true);
    expect(mongodbAdapter.querySchema.safeParse({ collection: "system.users" }).success).toBe(
      false,
    );
  });

  it("converts BSON values to their JSON form", () => {
    const id = new ObjectId("65f0c0ffee0000000000abcd");
    expect(
      plain({
        id,
        d: new Date("2026-01-02T03:04:05Z"),
        n: Decimal128.fromString("12.50"),
        l: Long.fromNumber(7),
        nested: [{ id }],
      }),
    ).toEqual({
      id: "65f0c0ffee0000000000abcd",
      d: "2026-01-02T03:04:05.000Z",
      n: 12.5,
      l: 7,
      nested: [{ id: "65f0c0ffee0000000000abcd" }],
    });
  });
});

describe.skipIf(!uri)("mongodb (integration, TAULER_MONGO_URL)", () => {
  const database = `tauler_test_${process.pid}`;
  // Created in beforeAll: a skipped suite still runs this body, and the URI may be unset.
  let admin: MongoClient;
  const config = { uri, database };
  let connection: Awaited<ReturnType<typeof mongodbAdapter.connect>>;
  const signal = () => new AbortController().signal;

  beforeAll(async () => {
    admin = new MongoClient(uri ?? "");
    await admin.connect();
    await admin
      .db(database)
      .collection("orders")
      .insertMany(
        Array.from({ length: 50 }, (_, i) => ({
          at: new Date(Date.UTC(2026, 0, 1 + i)),
          channel: i % 2 ? "web" : "store",
          total: Decimal128.fromString(`${10 + i}.5`),
          tags: ["a"],
        })),
      );
    connection = await mongodbAdapter.connect(mongodbAdapter.configSchema.parse(config), {
      signal: signal(),
    });
  });
  afterAll(async () => {
    await mongodbAdapter.disconnect?.(connection);
    await admin.db(database).dropDatabase();
    await admin.close();
  });

  it("conforms to the adapter contract", async () => {
    expect(
      await adapterContractProblems(mongodbAdapter, {
        config,
        query: { collection: "orders" },
        invalidQuery: { collection: "orders", pipeline: [{ $out: "x" }] },
      }),
    ).toEqual([]);
  });

  it("runs aggregation pipelines with the row limit applied on the server", async () => {
    const frame = await mongodbAdapter.query(
      connection,
      mongodbAdapter.querySchema.parse({
        collection: "orders",
        pipeline: [
          { $group: { _id: "$channel", revenue: { $sum: "$total" }, orders: { $sum: 1 } } },
          { $sort: { _id: 1 } },
        ],
      }),
      { signal: signal(), maxRows: 10 },
    );
    expect(frameProblems(frame)).toEqual([]);
    expect(frame.columns._id).toEqual(["store", "web"]);
    expect(frame.columns.orders).toEqual([25, 25]);
    const limited = await mongodbAdapter.query(
      connection,
      mongodbAdapter.querySchema.parse({ collection: "orders" }),
      { signal: signal(), maxRows: 3 },
    );
    expect(limited.rowCount).toBe(3);
    expect(Object.fromEntries(limited.fields.map((f) => [f.name, f.type]))).toMatchObject({
      _id: "string",
      at: "timestamp",
      total: "number",
      tags: "json",
    });
  });

  it("stops on abort", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error("stop")), 100);
    const slow = mongodbAdapter.querySchema.parse({
      collection: "orders",
      pipeline: [{ $match: { $expr: { $gt: [{ $size: { $range: [0, 5_000_000] } }, 0] } } }],
    });
    await expect(
      mongodbAdapter.query(connection, slow, { signal: controller.signal, maxRows: 100 }),
    ).rejects.toThrow("stop");
  });

  it("discovers collections with sampled fields and counts", async () => {
    const description = await mongodbAdapter.discover?.(connection, {
      signal: signal(),
      maxRows: 10,
    });
    expect(description?.collections).toMatchObject([
      { name: "orders", query: { collection: "orders" }, rowCount: 50 },
    ]);
  });
});
