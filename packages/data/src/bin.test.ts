import { parseDashboard, type Transform, TransformSchema } from "@tauler/core";
import { describe, expect, it } from "vitest";
import {
  applyTransforms,
  BinWidthError,
  createDataEngine,
  fromRows,
  memoryAdapter,
  TransformError,
  toRows,
} from "./index.js";

type Bin = Extract<Transform, { type: "bin" }>;
const bin = (values: unknown[], options: Partial<Bin> = {}) =>
  applyTransforms(fromRows(values.map((v, id) => ({ id, v }))), [
    { type: "bin", field: "v", ...options },
  ]);
/** Each range as [from, to, count]. */
const ranges = (values: unknown[], options: Partial<Bin> = {}) =>
  toRows(bin(values, options)).map((r) => [r.v_from, r.v_to, r.count]);

describe("bin", () => {
  it("makes round ranges, lowest first, with the empty ones", () => {
    expect(ranges([3, 41, 4, 5, 97], { bins: 5 })).toEqual([
      [0, 20, 3],
      [20, 40, 0],
      [40, 60, 1],
      [60, 80, 0],
      [80, 100, 1],
    ]);
    expect(bin([1, 2]).fields).toEqual([
      { name: "v_from", type: "number", nullable: false },
      { name: "v_to", type: "number", nullable: false },
      { name: "count", type: "integer", nullable: false },
    ]);
  });

  it("puts a value on a limit in the range that starts there, the highest one too", () => {
    expect(ranges([1, 2, 2, 3, 5], { width: 1 })).toEqual([
      [1, 2, 1],
      [2, 3, 2],
      [3, 4, 1],
      [4, 5, 0],
      [5, 6, 1],
    ]);
    // 0 to 100 by 10 takes eleven ranges, so ten at most makes them wider.
    const tens = Array.from({ length: 11 }, (_, i) => i * 10);
    expect(ranges(tens, { bins: 11 })).toHaveLength(11);
    expect(ranges(tens, { bins: 10 })).toHaveLength(6);
  });

  it("keeps decimal limits exact", () => {
    const tenths = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
    expect(ranges(tenths, { width: 0.1 }).map(([from, , n]) => [from, n])).toEqual(
      tenths.map((v) => [v, 1]),
    );
    expect(ranges([0.07, 0.14, 0.21, 0.35], { width: 0.07 })).toEqual([
      [0.07, 0.14, 1],
      [0.14, 0.21, 1],
      [0.21, 0.28, 1],
      [0.28, 0.35, 0],
      [0.35, 0.42, 1],
    ]);
  });

  it("handles negative numbers and ranges across zero", () => {
    expect(ranges([-15, -10, -0.5, 0, 4], { width: 10 })).toEqual([
      [-20, -10, 1],
      [-10, 0, 2],
      [0, 10, 2],
    ]);
    expect(ranges([-1, 1], { bins: 2 })).toEqual([
      [-2, 0, 1],
      [0, 2, 1],
    ]);
  });

  it("gives one single value a range 1 wide", () => {
    expect(ranges([42, 42])).toEqual([[42, 43, 2]]);
    expect(ranges([0.25])).toEqual([[0, 1, 1]]);
    expect(ranges([7], { width: 5 })).toEqual([[5, 10, 1]]);
  });

  it("collects what is no finite number in one last row without limits", () => {
    const others = [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, "5", true];
    const out = bin([1, ...others, 2], { width: 1 });
    expect(toRows(out)).toEqual([
      { v_from: 1, v_to: 2, count: 1 },
      { v_from: 2, v_to: 3, count: 1 },
      { v_from: null, v_to: null, count: 6 },
    ]);
    expect(out.fields[0]).toMatchObject({ type: "integer", nullable: true });
    expect(ranges([null, "x"])).toEqual([[null, null, 2]]);
  });

  it("makes no ranges without rows, and keeps the limits numbers", () => {
    const none = applyTransforms(fromRows([{ v: 1 }]), [
      { type: "limit", count: 0 },
      { type: "bin", field: "v" },
    ]);
    expect([none.rowCount, none.fields.map((f) => f.type)]).toEqual([0, ["number", "number"]]);
  });

  it("computes measures per range: an empty range counts 0 and has no sum", () => {
    const frame = fromRows([
      { age: 21, paid: 10, shop: "a" },
      { age: 25, paid: 5, shop: "a" },
      { age: 47, paid: null, shop: "b" },
    ]);
    const measures: Bin["measures"] = [
      { operation: "count", as: "rows" },
      { field: "paid", operation: "sum", as: "paid" },
      { field: "shop", operation: "countDistinct", as: "shops" },
    ];
    expect(
      toRows(applyTransforms(frame, [{ type: "bin", field: "age", width: 10, measures }])),
    ).toEqual([
      { age_from: 20, age_to: 30, rows: 2, paid: 15, shops: 1 },
      { age_from: 30, age_to: 40, rows: 0, paid: null, shops: 0 },
      { age_from: 40, age_to: 50, rows: 1, paid: null, shops: 1 },
    ]);
  });

  it("can be regrouped from narrow ranges, because limits belong to the range they start", () => {
    const values = Array.from({ length: 500 }, (_, i) => ((i * 7919) % 2003) / 10 - 60);
    const narrow = bin(values, { width: 0.5 });
    const regrouped = applyTransforms(narrow, [
      {
        type: "bin",
        field: "v_from",
        width: 25,
        measures: [{ field: "count", operation: "sum", as: "count" }],
      },
    ]);
    expect(toRows(regrouped).map((r) => r.count)).toEqual(
      ranges(values, { width: 25 }).map((r) => r[2]),
    );
  });

  it("refuses a width that would make too many ranges, or ranges too narrow to tell apart", () => {
    expect(() => bin([0, 1e9], { width: 0.001 })).toThrow(BinWidthError);
    expect(() => bin([1e17, 1e17 + 64], { width: 1 })).toThrow(BinWidthError);
    expect(ranges([0, 999], { width: 1 })).toHaveLength(1000);
    expect(() => bin([0, 1000], { width: 1 })).toThrow(BinWidthError);
    expect(() => bin([1], { width: Number.MIN_VALUE })).toThrow(BinWidthError);
  });

  it("holds every value in its range and never makes more than asked, whatever the numbers", () => {
    // A fixed pseudo-random sequence, so a failure can be repeated.
    let seed = 1;
    const random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    for (let round = 0; round < 400; round++) {
      const scale = 10 ** Math.floor(random() * 40 - 20);
      const offset = (random() - 0.5) * scale * 10 ** Math.floor(random() * 18);
      const values = Array.from({ length: 30 }, () => offset + (random() - 0.5) * scale);
      const bins = 2 + Math.floor(random() * 60);
      const out = toRows(bin(values, { bins })) as Record<string, number>[];
      expect(out.length).toBeLessThanOrEqual(bins);
      out.forEach((r, i) => {
        const [from, to] = [r.v_from as number, r.v_to as number];
        expect(from).toBeLessThan(to);
        if (i) expect(from).toBe(out[i - 1]?.v_to);
        expect(r.count).toBe(values.filter((v) => v >= from && v < to).length);
      });
      expect(out[0]?.count).toBeGreaterThan(0);
      expect(out.at(-1)?.count).toBeGreaterThan(0);
    }
  });

  it("survives the largest and smallest numbers", () => {
    expect(ranges([0, 1e300], { bins: 4 }).at(-1)?.[2]).toBe(1);
    expect(ranges([0, Number.MIN_VALUE]).map((r) => r[2])).toEqual([2]);
    expect(() => bin([-Number.MAX_VALUE, Number.MAX_VALUE], { bins: 2 })).toThrow(BinWidthError);
  });

  it("reports fields that do not exist", () => {
    expect(() => bin([1], { field: "nope" })).toThrow(TransformError);
    expect(() => bin([1], { measures: [{ field: "nope", operation: "sum", as: "x" }] })).toThrow(
      TransformError,
    );
  });

  it("validates its settings", () => {
    const ok = (t: object) => TransformSchema.safeParse({ type: "bin", field: "v", ...t }).success;
    expect([{}, { bins: 2 }, { width: 0.1 }, { bins: 1000 }].map(ok)).toEqual(Array(4).fill(true));
    expect(
      [{ bins: 1 }, { bins: 1001 }, { bins: 2.5 }, { width: 0 }, { width: -1 }, { x: 1 }].map(ok),
    ).toEqual(Array(6).fill(false));
  });

  it("names the transform whose width is too small", async () => {
    const parsed = parseDashboard({
      schemaVersion: 1,
      id: "d",
      metadata: { title: "T" },
      sources: { mem: { adapter: "memory" } },
      datasets: {
        ages: {
          source: "mem",
          query: { table: "t" },
          transforms: [
            { type: "limit", count: 5 },
            { type: "bin", field: "v", width: 0.0001 },
          ],
        },
      },
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const engine = createDataEngine({
      adapters: [memoryAdapter],
      connections: () => ({ tables: { t: [{ v: 1 }, { v: 90 }] } }),
    });
    expect(await engine.runDataset(parsed.value, "ages")).toMatchObject({
      ok: false,
      errors: [
        {
          code: "BIN_WIDTH_TOO_SMALL",
          path: "/datasets/ages/transforms/1",
          details: { width: 0.0001, maxBins: 1000 },
        },
      ],
    });
  });
});
