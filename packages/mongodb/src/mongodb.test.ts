import type { JsonValue as Json, Transform } from "@tauler/core";
import { adapterContractProblems, applyTransforms, frameProblems } from "@tauler/data";
import { Decimal128, Long, MongoClient, ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forbiddenOperator, mongodbAdapter, plain, pushDownPipeline } from "./index.js";

const uri = process.env.TAULER_MONGO_URL;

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
  // Partly pushed: the calculate and everything after it runs in memory.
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
  { id: 1, region: "north", qty: 5, at: new Date("2026-01-01T10:00:00Z"), note: "a" },
  { id: 2, region: "south", qty: null, at: new Date("2026-01-02T00:00:00Z"), note: "" },
  { id: 3, region: null, qty: 1, at: new Date("2026-01-02T23:59:00Z"), note: null },
  { id: 4, region: "east", qty: 3, at: new Date("2026-01-03T00:00:00Z"), note: "b" },
  { id: 5, region: "north", qty: 3, at: new Date("2026-01-03T18:30:00Z"), note: "" },
  { id: 6, region: "south", qty: 8, at: new Date("2026-01-04T00:00:00Z"), note: null },
];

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

it("pushes plain transforms as pipeline stages and never operator-like names", () => {
  const base = mongodbAdapter.querySchema.parse({ collection: "c" });
  const { query, consumed } = pushDownPipeline(base, [
    { type: "filter", field: "a", operator: "in", value: ["x", "y"] },
    { type: "select", fields: ["a"] },
    { type: "limit", count: 3 },
    { type: "filter", field: "a", operator: "eq", value: "x" },
  ]);
  expect(consumed).toBe(3);
  expect(query.pipeline).toEqual([
    { $match: { a: { $in: ["x", "y"] } } },
    { $project: { _id: 0, a: 1 } },
    { $limit: 3 },
  ]);
  for (const t of [
    { type: "filter", field: "$where", operator: "eq", value: 1 },
    { type: "filter", field: "a.b", operator: "eq", value: 1 },
    { type: "filter", field: "a", operator: "eq", value: { $gt: "" } },
    { type: "aggregate", groupBy: ["a"], measures: [{ operation: "count", as: "n" }] },
  ] as Transform[])
    expect(pushDownPipeline(base, [t]).consumed).toBe(0);
});

it("compares days with both text and dates", () => {
  const base = mongodbAdapter.querySchema.parse({ collection: "c" });
  const match = (operator: "between" | "gt", value: Json) =>
    pushDownPipeline(base, [{ type: "filter", field: "d", operator, value }]).query.pipeline;
  expect(match("between", ["2026-01-01", "2026-01-31"])).toEqual([
    {
      $match: {
        $or: [
          { d: { $gte: "2026-01-01", $lt: "2026-02-01" } },
          { d: { $gte: new Date("2026-01-01"), $lt: new Date("2026-02-01") } },
        ],
      },
    },
  ]);
  expect(match("between", [1, 5])).toEqual([{ $match: { d: { $gte: 1, $lte: 5 } } }]);
  expect(match("gt", "1")).toEqual([{ $match: { d: { $gt: "1" } } }]);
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

  it("gives the same rows with push-down as fully in memory", async () => {
    await admin
      .db(database)
      .collection("items")
      .insertMany(ROWS.map((r) => ({ ...r })));
    const base = mongodbAdapter.querySchema.parse({
      collection: "items",
      pipeline: [{ $project: { _id: 0 } }],
    });
    for (const transforms of CASES) {
      const memory = applyTransforms(
        await mongodbAdapter.query(connection, base, { signal: signal(), maxRows: 100 }),
        transforms,
      );
      const pushed = pushDownPipeline(base, transforms);
      expect(pushed.consumed).toBeGreaterThan(0);
      const frame = applyTransforms(
        await mongodbAdapter.query(connection, pushed.query, { signal: signal(), maxRows: 100 }),
        transforms.slice(pushed.consumed),
      );
      expect(frame.columns, JSON.stringify(transforms)).toEqual(memory.columns);
    }
    await admin.db(database).collection("items").drop(); // keeps the discovery test's view intact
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
    // Early enough that even a fast runner cannot finish the slow pipeline first.
    setTimeout(() => controller.abort(new Error("stop")), 10);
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
