/**
 * Calculated-field expressions: a small, safe language parsed into an AST and evaluated by
 * walking it. Never `eval`/`Function`, no property access, no loops: only field references,
 * literals, operators and a fixed set of functions.
 *
 *   revenue - cost
 *   if(orders > 0, revenue / orders, null)
 *   round([unit price] * 1.21, 2)
 *   concat(upper(region), " ", year(month))
 *
 * Nulls propagate (null + 1 is null), division by zero is null, comparisons with null are
 * null (treated as false). `and`/`or`/`not` work on truthiness.
 */

export type Expression =
  | { kind: "literal"; value: string | number | boolean | null }
  | { kind: "field"; name: string }
  | { kind: "unary"; op: "-" | "not"; arg: Expression }
  | { kind: "binary"; op: BinaryOp; left: Expression; right: Expression }
  | { kind: "call"; name: string; args: Expression[] };

type BinaryOp = "+" | "-" | "*" | "/" | "%" | "=" | "!=" | "<" | "<=" | ">" | ">=" | "and" | "or";

export const MAX_EXPRESSION_LENGTH = 2000;
const MAX_DEPTH = 64;

export class ExpressionError extends Error {
  constructor(
    message: string,
    /** 0-based character offset of the problem. */
    readonly position: number,
  ) {
    super(message);
    this.name = "ExpressionError";
  }
}

type Value = string | number | boolean | null;
type Token =
  | { t: "num"; v: number; at: number }
  | { t: "str"; v: string; at: number }
  | { t: "id"; v: string; at: number }
  | { t: "field"; v: string; at: number }
  | { t: "op"; v: string; at: number }
  | { t: "end"; at: number };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i] as string;
    if (/\s/.test(c)) {
      i++;
    } else if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(text.slice(i));
      if (!m) throw new ExpressionError(`Unexpected "${c}".`, i);
      tokens.push({ t: "num", v: Number(m[0]), at: i });
      i += m[0].length;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      let s = "";
      while (j < text.length && text[j] !== c) {
        if (text[j] === "\\" && j + 1 < text.length) j++;
        s += text[j];
        j++;
      }
      if (j >= text.length) throw new ExpressionError("Unterminated string.", i);
      tokens.push({ t: "str", v: s, at: i });
      i = j + 1;
    } else if (c === "[") {
      const end = text.indexOf("]", i);
      if (end < 0) throw new ExpressionError('Missing "]" after field name.', i);
      const name = text.slice(i + 1, end);
      if (!name) throw new ExpressionError("Empty field name.", i);
      tokens.push({ t: "field", v: name, at: i });
      i = end + 1;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i)) as RegExpExecArray;
      tokens.push({ t: "id", v: m[0], at: i });
      i += m[0].length;
    } else {
      const two = text.slice(i, i + 2);
      const op = ["<=", ">=", "!=", "<>", "=="].includes(two) ? two : c;
      if (!"+-*/%()<>=,!".includes(op[0] as string) || (op === "!" && two !== "!="))
        throw new ExpressionError(`Unexpected "${c}".`, i);
      tokens.push({ t: "op", v: op === "<>" ? "!=" : op === "==" ? "=" : op, at: i });
      i += op.length;
    }
  }
  tokens.push({ t: "end", at: text.length });
  return tokens;
}

/** Functions callable from expressions: name → [min args, max args, implementation]. */
const FUNCTIONS: Record<string, [number, number, (args: Value[]) => Value]> = {
  if: [3, 3, ([c, a, b]) => (truthy(c ?? null) ? (a ?? null) : (b ?? null))],
  coalesce: [1, 32, (args) => args.find((a) => a !== null) ?? null],
  is_null: [1, 1, ([a]) => a === null],
  round: [1, 2, ([x, d]) => (num(x) === null ? null : roundTo(num(x) as number, num(d) ?? 0))],
  abs: [1, 1, ([x]) => mapNum(x, Math.abs)],
  floor: [1, 1, ([x]) => mapNum(x, Math.floor)],
  ceil: [1, 1, ([x]) => mapNum(x, Math.ceil)],
  sqrt: [1, 1, ([x]) => mapNum(x, (n) => (n < 0 ? Number.NaN : Math.sqrt(n)))],
  min: [1, 32, (args) => numbersOrNull(args, Math.min)],
  max: [1, 32, (args) => numbersOrNull(args, Math.max)],
  lower: [1, 1, ([s]) => mapStr(s, (v) => v.toLowerCase())],
  upper: [1, 1, ([s]) => mapStr(s, (v) => v.toUpperCase())],
  trim: [1, 1, ([s]) => mapStr(s, (v) => v.trim())],
  length: [1, 1, ([s]) => (s === null ? null : String(s).length)],
  concat: [1, 32, (args) => args.map((a) => (a === null ? "" : String(a))).join("")],
  year: [1, 1, ([d]) => datePart(d, 0, 4)],
  month: [1, 1, ([d]) => datePart(d, 5, 7)],
  day: [1, 1, ([d]) => datePart(d, 8, 10)],
  quarter: [1, 1, ([d]) => mapNum(datePart(d, 5, 7), (m) => Math.ceil(m / 3))],
  date_trunc: [2, 2, ([unit, d]) => truncateDate(unit ?? null, d ?? null)],
};

/** Units date_trunc() accepts, for its parse-time check. */
const DATE_UNITS = ["year", "quarter", "month", "week", "day"];

/** The first day of the date's year, quarter, month or week, or the day itself ("2026-04-01"). */
function truncateDate(unit: Value, d: Value): Value {
  const year = datePart(d, 0, 4);
  const month = datePart(d, 5, 7);
  const day = datePart(d, 8, 10);
  if (year === null || month === null || day === null || typeof unit !== "string") return null;
  if (unit === "week" || unit === "day") {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    // A day that does not exist, such as February 31, would roll over into the next month.
    if (date.getUTCMonth() !== month - 1) return null;
    // Weeks start on Monday, as in ISO 8601 and PostgreSQL's date_trunc.
    if (unit === "week") date.setUTCDate(day - ((date.getUTCDay() + 6) % 7));
    return date.toISOString().slice(0, 10);
  }
  const first =
    unit === "year"
      ? 1
      : unit === "quarter"
        ? month - ((month - 1) % 3)
        : unit === "month"
          ? month
          : 0;
  return first ? `${String(year).padStart(4, "0")}-${String(first).padStart(2, "0")}-01` : null;
}

/** Names of the functions expressions may call, for editors and agents. */
export const EXPRESSION_FUNCTIONS: readonly string[] = Object.keys(FUNCTIONS);

const truthy = (v: Value) => v !== null && v !== false && v !== 0 && v !== "";
const num = (v: Value | undefined): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const finite = (n: number): number | null => (Number.isFinite(n) ? n : null);
const mapNum = (v: Value | undefined, f: (n: number) => number) => {
  const n = num(v);
  return n === null ? null : finite(f(n));
};
const mapStr = (v: Value | undefined, f: (s: string) => string) =>
  typeof v === "string" ? f(v) : v === null || v === undefined ? null : f(String(v));
const roundTo = (n: number, digits: number) => {
  const d = Math.min(Math.max(Math.trunc(digits), 0), 12);
  return Math.round(n * 10 ** d) / 10 ** d;
};
const numbersOrNull = (args: Value[], f: (...n: number[]) => number) => {
  const ns = args.map(num).filter((n): n is number => n !== null);
  return ns.length === 0 ? null : f(...ns);
};
/** Year/month/day of an ISO date or timestamp string ("2026-03-15", "2026-03-15T10:00Z"). */
const datePart = (v: Value | undefined, from: number, to: number) =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? Number(v.slice(from, to)) : null;

/** Parse an expression. Throws ExpressionError with the offending position. */
export function parseExpression(text: string): Expression {
  if (text.length > MAX_EXPRESSION_LENGTH)
    throw new ExpressionError(
      `Expression is longer than ${MAX_EXPRESSION_LENGTH} characters.`,
      MAX_EXPRESSION_LENGTH,
    );
  const tokens = tokenize(text);
  let pos = 0;
  const peek = () => tokens[pos] as Token;
  const next = () => tokens[pos++] as Token;
  const isOp = (v: string) => {
    const t = peek();
    return (t.t === "op" && t.v === v) || (t.t === "id" && t.v.toLowerCase() === v);
  };
  const expect = (v: string) => {
    if (!isOp(v)) throw new ExpressionError(`Expected "${v}".`, peek().at);
    next();
  };

  // Precedence climbing: or < and < not < comparison < additive < multiplicative < unary.
  const levels: string[][] = [
    ["or"],
    ["and"],
    ["=", "!=", "<", "<=", ">", ">="],
    ["+", "-"],
    ["*", "/", "%"],
  ];

  function binary(level: number, depth: number): Expression {
    if (depth > MAX_DEPTH) throw new ExpressionError("Expression is nested too deeply.", peek().at);
    if (level === 2 && isOp("not")) {
      next();
      return { kind: "unary", op: "not", arg: binary(level, depth + 1) };
    }
    if (level >= levels.length) return unary(depth + 1);
    let left = binary(level + 1, depth + 1);
    const ops = levels[level] as string[];
    for (;;) {
      const op = ops.find(isOp);
      if (!op) return left;
      next();
      left = { kind: "binary", op: op as BinaryOp, left, right: binary(level + 1, depth + 1) };
    }
  }

  function unary(depth: number): Expression {
    if (depth > MAX_DEPTH) throw new ExpressionError("Expression is nested too deeply.", peek().at);
    if (isOp("-")) {
      next();
      return { kind: "unary", op: "-", arg: unary(depth + 1) };
    }
    const t = next();
    switch (t.t) {
      case "num":
        return { kind: "literal", value: t.v };
      case "str":
        return { kind: "literal", value: t.v };
      case "field":
        return { kind: "field", name: t.v };
      case "id": {
        const lower = t.v.toLowerCase();
        if (lower === "true" || lower === "false")
          return { kind: "literal", value: lower === "true" };
        if (lower === "null") return { kind: "literal", value: null };
        if (!isOp("(")) return { kind: "field", name: t.v };
        // Own properties only: "constructor" or "__proto__" must not resolve to Object's.
        const spec = Object.hasOwn(FUNCTIONS, lower) ? FUNCTIONS[lower] : undefined;
        if (!spec)
          throw new ExpressionError(
            `Unknown function "${t.v}". Available: ${EXPRESSION_FUNCTIONS.join(", ")}.`,
            t.at,
          );
        next();
        const args: Expression[] = [];
        if (!isOp(")")) {
          do args.push(binary(0, depth + 1));
          while (isOp(",") && next());
        }
        expect(")");
        if (args.length < spec[0] || args.length > spec[1])
          throw new ExpressionError(
            `${lower}() takes ${spec[0] === spec[1] ? spec[0] : `${spec[0]} to ${spec[1]}`} arguments, got ${args.length}.`,
            t.at,
          );
        const unit = args[0];
        if (
          lower === "date_trunc" &&
          unit?.kind === "literal" &&
          !DATE_UNITS.includes(String(unit.value))
        )
          throw new ExpressionError(
            `date_trunc() unit must be one of ${DATE_UNITS.map((u) => `'${u}'`).join(", ")}.`,
            t.at,
          );
        return { kind: "call", name: lower, args };
      }
      case "op":
        if (t.v === "(") {
          const inner = binary(0, depth + 1);
          expect(")");
          return inner;
        }
        throw new ExpressionError(`Unexpected "${t.v}".`, t.at);
      default:
        throw new ExpressionError("Expression ends too early.", t.at);
    }
  }

  const ast = binary(0, 0);
  if (peek().t !== "end")
    throw new ExpressionError(`Unexpected "${text.slice(peek().at, peek().at + 10)}".`, peek().at);
  return ast;
}

/** Field names an expression reads. */
export function expressionFields(expr: Expression, found = new Set<string>()): Set<string> {
  if (expr.kind === "field") found.add(expr.name);
  else if (expr.kind === "unary") expressionFields(expr.arg, found);
  else if (expr.kind === "binary") {
    expressionFields(expr.left, found);
    expressionFields(expr.right, found);
  } else if (expr.kind === "call") for (const a of expr.args) expressionFields(a, found);
  return found;
}

function compareValues(a: Value, b: Value): number | null {
  if (a === null || b === null) return null;
  if (typeof a === "number" && typeof b === "number") return a - b;
  const [x, y] = [String(a), String(b)];
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Evaluate against one row. Unknown or non-scalar values count as null. */
export function evaluateExpression(
  expr: Expression,
  row: Readonly<Record<string, unknown>>,
): Value {
  switch (expr.kind) {
    case "literal":
      return expr.value;
    case "field": {
      const v = row[expr.name];
      return typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : null;
    }
    case "unary": {
      const v = evaluateExpression(expr.arg, row);
      return expr.op === "not" ? (v === null ? null : !truthy(v)) : mapNum(v, (n) => -n);
    }
    case "call":
      return (FUNCTIONS[expr.name] as (typeof FUNCTIONS)[string])[2](
        expr.args.map((a) => evaluateExpression(a, row)),
      );
    case "binary": {
      const l = evaluateExpression(expr.left, row);
      // Short-circuit like SQL's three-valued logic for the common cases.
      if (expr.op === "and") {
        if (l !== null && !truthy(l)) return false;
        const r = evaluateExpression(expr.right, row);
        if (r !== null && !truthy(r)) return false;
        return l === null || r === null ? null : true;
      }
      if (expr.op === "or") {
        if (l !== null && truthy(l)) return true;
        const r = evaluateExpression(expr.right, row);
        if (r !== null && truthy(r)) return true;
        return l === null || r === null ? null : false;
      }
      const r = evaluateExpression(expr.right, row);
      if (["=", "!=", "<", "<=", ">", ">="].includes(expr.op)) {
        const c = compareValues(l, r);
        if (c === null) return null;
        return { "=": c === 0, "!=": c !== 0, "<": c < 0, "<=": c <= 0, ">": c > 0, ">=": c >= 0 }[
          expr.op as "="
        ];
      }
      const a = num(l);
      const b = num(r);
      if (a === null || b === null) return null;
      switch (expr.op) {
        case "+":
          return finite(a + b);
        case "-":
          return finite(a - b);
        case "*":
          return finite(a * b);
        case "/":
          return b === 0 ? null : finite(a / b);
        default:
          return b === 0 ? null : finite(a % b);
      }
    }
  }
}
