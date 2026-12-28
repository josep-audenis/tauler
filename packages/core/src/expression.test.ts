import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createDashboard,
  ExpressionError,
  evaluateExpression,
  expressionFields,
  parseExpression,
} from "./index.js";

const run = (text: string, row: Record<string, unknown> = {}) =>
  evaluateExpression(parseExpression(text), row);

describe("expressions", () => {
  it("evaluates arithmetic, precedence, comparisons and logic", () => {
    expect(run("1 + 2 * 3 - 4 / 2")).toBe(5);
    expect(run("(1 + 2) * 3 % 4")).toBe(1);
    expect(run("-revenue + 10", { revenue: 4 })).toBe(6);
    expect(run("a >= 2 and not b = 'x' or false", { a: 2, b: "y" })).toBe(true);
    expect(run("a <> 1", { a: 1 })).toBe(false);
  });

  it("propagates nulls and never produces NaN or Infinity", () => {
    expect(run("missing + 1")).toBeNull();
    expect(run("10 / 0")).toBeNull();
    expect(run("1e308 * 10")).toBeNull();
    expect(run("sqrt(-1)")).toBeNull();
    expect(run("x > 1", { x: null })).toBeNull();
    expect(run("null or true")).toBe(true);
    expect(run("null and false")).toBe(false);
  });

  it("calls whitelisted functions and reads bracketed field names", () => {
    expect(
      run("if(orders > 0, round(revenue / orders, 2), null)", { orders: 3, revenue: 10 }),
    ).toBe(3.33);
    expect(
      run("concat(upper([sales region]), '-', year(month))", {
        "sales region": "north",
        month: "2026-03-01",
      }),
    ).toBe("NORTH-2026");
    expect(run("coalesce(a, b, 7)", { a: null })).toBe(7);
    expect(run("max(1, x, 3)", { x: "text" })).toBe(3);
    expect([...expressionFields(parseExpression("if(a > b, [c d], 0)"))]).toEqual([
      "a",
      "b",
      "c d",
    ]);
  });

  it("rejects unknown functions, inherited names and malformed input with a position", () => {
    for (const [text, position] of [
      ["constructor(1)", 0],
      ["__proto__(1)", 0],
      ["round(1, 2, 3)", 0],
      ["1 +", 3],
      ["a ; b", 2],
      ["'open", 0],
    ] as const) {
      const error = (() => {
        try {
          parseExpression(text);
        } catch (e) {
          return e;
        }
      })();
      expect(error).toBeInstanceOf(ExpressionError);
      expect((error as ExpressionError).position).toBe(position);
    }
    expect(() => parseExpression("(".repeat(500))).toThrow(/nested too deeply/);
    expect(() => parseExpression("1+".repeat(1500))).toThrow(/longer than/);
  });

  it("never throws anything but ExpressionError on arbitrary input", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (text) => {
        try {
          const ast = parseExpression(text);
          evaluateExpression(ast, { a: 1, b: "x" });
        } catch (e) {
          expect(e).toBeInstanceOf(ExpressionError);
        }
      }),
    );
  });

  it("is validated with the document: bad expressions, unknown joins and cycles", () => {
    const dash = createDashboard({ title: "t" });
    const res = dash.transaction([
      { type: "source.add", payload: { id: "s", adapter: "memory" } },
      {
        type: "dataset.add",
        payload: {
          id: "a",
          source: "s",
          transforms: [{ type: "calculate", as: "x", expression: "1 +" }],
        },
      },
      {
        type: "dataset.add",
        payload: {
          id: "b",
          source: "s",
          transforms: [{ type: "join", dataset: "c", on: [{ left: "k", right: "k" }] }],
        },
      },
      {
        type: "dataset.add",
        payload: {
          id: "c",
          source: "s",
          transforms: [{ type: "join", dataset: "b", on: [{ left: "k", right: "k" }] }],
        },
      },
      {
        type: "dataset.add",
        payload: {
          id: "d",
          source: "s",
          transforms: [{ type: "join", dataset: "zzz", on: [{ left: "k", right: "k" }] }],
        },
      },
    ]);
    expect(!res.ok && res.errors.map((e) => [e.code, e.path])).toEqual([
      ["INVALID_EXPRESSION", "/datasets/a/transforms/0/expression"],
      ["JOIN_CYCLE", "/datasets/b"],
      ["JOIN_CYCLE", "/datasets/c"],
      ["UNKNOWN_DATASET", "/datasets/d/transforms/0/dataset"],
    ]);
  });

  it("reports a measure of a bin with the name of a limit, which it would replace", () => {
    const measures = ["age_from", "from", "age_to", "other_to"].map((as) => ({
      operation: "count",
      as,
    }));
    const res = createDashboard().transaction([
      { type: "source.add", payload: { id: "s", adapter: "memory" } },
      {
        type: "dataset.add",
        payload: {
          id: "d",
          source: "s",
          transforms: [
            { type: "limit", count: 9 },
            { type: "bin", field: "age", measures },
          ],
        },
      },
    ]);
    expect(!res.ok && res.errors.map((e) => [e.code, e.path])).toEqual([
      ["MEASURE_NAME_TAKEN", "/datasets/d/transforms/1/measures/0/as"],
      ["MEASURE_NAME_TAKEN", "/datasets/d/transforms/1/measures/2/as"],
    ]);
  });
});
