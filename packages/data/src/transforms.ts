import {
  type AggregateOperation,
  addDays,
  type ComparisonOperator,
  evaluateExpression,
  expressionFields,
  isUnset,
  MAX_BINS,
  parseExpression,
  type Transform,
  truncateDate,
} from "@tauler/core";
import { type DataFrame, fromRows, inferType, type Row, sliceFrame, toRows } from "./frame.js";

/** Thrown for transforms that reference missing fields; the engine reports it as a structured issue. */
export class TransformError extends Error {
  constructor(
    readonly index: number,
    readonly field: string,
    readonly availableFields: string[],
  ) {
    super(`Transform ${index}: field "${field}" does not exist.`);
    this.name = "TransformError";
  }
}

/** A join would produce more rows than the engine allows. */
export class JoinTooLargeError extends Error {
  constructor(
    readonly index: number,
    readonly maxRows: number,
  ) {
    super(
      `Transform ${index}: the join produces more than ${maxRows} rows. Filter or aggregate first.`,
    );
    this.name = "JoinTooLargeError";
  }
}

/** A `bin` whose width is too small for its values: too many ranges, or limits that would coincide. */
export class BinWidthError extends Error {
  constructor(
    readonly index: number,
    readonly width: number,
  ) {
    super(
      `Transform ${index}: ranges of width ${width} are too narrow for these values (at most ${MAX_BINS} ranges). Use a larger width.`,
    );
    this.name = "BinWidthError";
  }
}

export interface TransformContext {
  /** Results of the datasets this one joins, by dataset id. */
  datasets?: Readonly<Record<string, DataFrame>>;
  /** Upper bound for rows a join may produce. */
  maxRows?: number;
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1; // nulls last
  if (b === null || b === undefined) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a) < String(b) ? -1 : 1;
}

/**
 * The comparisons a `between` stands for, one per limit that is set. A last day without a time is
 * included whole: a timestamp in it is before the next day.
 */
export function betweenFilters(
  limits: unknown,
): { operator: "gte" | "lte" | "lt"; value: string | number | boolean }[] {
  const [from, to] = Array.isArray(limits) ? limits : [];
  const isLastDay = typeof to === "string" && truncateDate("day", to) === to;
  return [
    ...(isUnset(from) ? [] : [{ operator: "gte" as const, value: from }]),
    ...(isUnset(to)
      ? []
      : isLastDay
        ? [{ operator: "lt" as const, value: addDays(to, 1) }]
        : [{ operator: "lte" as const, value: to }]),
  ];
}

function matches(value: unknown, operator: ComparisonOperator, operand: unknown): boolean {
  switch (operator) {
    case "eq":
      return value === operand;
    case "neq":
      return value !== operand;
    case "in":
      return Array.isArray(operand) && operand.includes(value ?? null);
    case "isEmpty":
      return value === null || value === undefined || value === "";
    case "notEmpty":
      return value !== null && value !== undefined && value !== "";
    case "between":
      return betweenFilters(operand).every((f) => matches(value, f.operator, f.value));
    case "isNull":
      return value === null || value === undefined;
    case "notNull":
      return value !== null && value !== undefined;
    case "contains":
      return (
        value !== null &&
        value !== undefined &&
        (typeof operand === "string" || typeof operand === "number") &&
        String(value).toLowerCase().includes(String(operand).toLowerCase())
      );
    default: {
      if (value === null || value === undefined) return false;
      const c = compare(value, operand);
      return operator === "gt"
        ? c > 0
        : operator === "gte"
          ? c >= 0
          : operator === "lt"
            ? c < 0
            : c <= 0;
    }
  }
}

function aggregate(values: unknown[], operation: AggregateOperation): unknown {
  if (operation === "count") return values.filter((v) => v !== null && v !== undefined).length;
  if (operation === "countDistinct")
    return new Set(values.filter((v) => v !== null && v !== undefined)).size;
  if (operation === "first") return values[0] ?? null;
  if (operation === "last") return values.at(-1) ?? null;
  const numbers = values.filter((v): v is number => typeof v === "number" && !Number.isNaN(v));
  if (numbers.length === 0) return null;
  switch (operation) {
    case "sum":
      return numbers.reduce((s, n) => s + n, 0);
    case "avg":
      return numbers.reduce((s, n) => s + n, 0) / numbers.length;
    case "min":
      return Math.min(...numbers);
    default:
      return Math.max(...numbers);
  }
}

/** Public so the KPI widget and others aggregate exactly like the `aggregate` transform. */
export { aggregate as aggregateValues };

/** A positive number as `digits` × 10^`power`, exactly as it is written. */
function decimal(value: number): { digits: bigint; power: number } {
  const [mantissa = "", exponent] = value.toExponential().split("e");
  const digits = mantissa.replace(".", "");
  return { digits: BigInt(digits), power: Number(exponent) - digits.length + 1 };
}

/**
 * Limits of the ranges of this width that hold `min` to `max`, or undefined when they would be
 * more than `most` or too narrow to tell apart. Limits are multiples of the width in decimal, so
 * the third multiple of 0.1 is 0.3 and not 0.30000000000000004.
 */
function rangeLimits(min: number, max: number, width: number, most: number) {
  const { digits, power } = decimal(width);
  const limit = (i: number) => Number(`${BigInt(i) * digits}e${power}`);
  /** Which range holds the value: the division may be off by one next to a limit. */
  const rangeOf = (value: number) => {
    const i = Math.floor(value / width);
    return limit(i + 1) <= value ? i + 1 : limit(i) > value ? i - 1 : i;
  };
  if (!(Math.max(Math.abs(min), Math.abs(max)) / width < 2 ** 51)) return undefined;
  const first = rangeOf(min);
  const count = rangeOf(max) - first + 1;
  if (count > most) return undefined;
  const limits = Array.from({ length: count + 1 }, (_, i) => limit(first + i));
  return limits.every(Number.isFinite) ? limits : undefined;
}

/** Limits of at most `bins` ranges whose width is 1, 2 or 5 times a power of ten. */
function roundLimits(min: number, max: number, bins: number) {
  const span = max / bins - min / bins;
  // One single value has no spread to divide: its range is 1 wide.
  const start = span === 0 ? 0 : Math.max(-300, Math.floor(Math.log10(span)));
  for (let power = start; power <= 307; power++)
    for (const digit of [1, 2, 5]) {
      const limits = rangeLimits(min, max, Number(`${digit}e${power}`), bins);
      if (limits) return limits;
    }
  return undefined;
}

/** One row per range of `field`, then one without limits for the values that are no number. */
function bin(frame: DataFrame, t: Extract<Transform, { type: "bin" }>, index: number): DataFrame {
  const values = frame.columns[t.field] ?? [];
  const usable = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const v of values)
    if (usable(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  let limits: number[] = [];
  if (min <= max) {
    const found =
      t.width === undefined
        ? roundLimits(min, max, t.bins ?? 10)
        : rangeLimits(min, max, t.width, MAX_BINS);
    if (!found) throw new BinWidthError(index, t.width ?? max - min);
    limits = found;
  }
  const ranges: number[][] = limits.slice(1).map(() => []);
  const rest: number[] = [];
  for (let i = 0; i < frame.rowCount; i++) {
    const v = values[i];
    if (!usable(v)) {
      rest.push(i);
      continue;
    }
    // The last limit at or below the value.
    let low = 0;
    let high = limits.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if ((limits[middle] as number) <= v) low = middle;
      else high = middle;
    }
    ranges[low]?.push(i);
  }
  const measures = t.measures ?? [{ operation: "count" as const, as: "count" }];
  const row = (rows: number[], from: number | null, to: number | null): Row => ({
    [`${t.field}_from`]: from,
    [`${t.field}_to`]: to,
    ...Object.fromEntries(measures.map((m) => [m.as, measure(frame, rows, m)])),
  });
  const rows = ranges.map((r, i) => row(r, limits[i] ?? null, limits[i + 1] ?? null));
  if (rest.length) rows.push(row(rest, null, null));
  return fromRows(
    rows,
    ["from", "to"].map((end) => ({ name: `${t.field}_${end}`, type: "number", nullable: false })),
  );
}

/** One measure of an aggregation over the rows at `index`. Without a field, it counts them. */
function measure(
  frame: DataFrame,
  index: readonly number[],
  m: { field?: string | undefined; operation: AggregateOperation },
): unknown {
  if (!m.field) return index.length;
  const column = frame.columns[m.field] ?? [];
  return aggregate(
    index.map((i) => column[i] ?? null),
    m.operation,
  );
}

/** The rows at `index`, in that order, as a frame with the same fields. */
function take(frame: DataFrame, index: readonly number[]): DataFrame {
  const columns: Record<string, unknown[]> = {};
  for (const f of frame.fields) {
    const column = frame.columns[f.name] ?? [];
    columns[f.name] = index.map((i) => column[i] ?? null);
  }
  return { fields: frame.fields, columns, rowCount: index.length };
}

// Filter, sort, limit, select, calculate and bin work on the columns directly; the other transforms go
// through row objects.
// shortcut: row-based, in memory, single-threaded. Adapters with `pushDown` take the leading
// transforms to the database; the rest run here. A columnar engine (DuckDB) is the upgrade path
// once profiling shows large joins or calculations dominate.
export function applyTransforms(
  frame: DataFrame,
  transforms: readonly Transform[],
  context: TransformContext = {},
): DataFrame {
  let current = frame;
  transforms.forEach((t, index) => {
    const names = current.fields.map((f) => f.name);
    const need = (field: string) => {
      if (!names.includes(field)) throw new TransformError(index, field, names);
    };
    const column = (field: string) => current.columns[field] ?? [];
    switch (t.type) {
      case "select": {
        t.fields.forEach(need);
        const keep = [...new Set(t.fields)];
        current = {
          fields: keep.flatMap((f) => current.fields.filter((x) => x.name === f)),
          columns: Object.fromEntries(keep.map((f) => [f, column(f)])),
          rowCount: current.rowCount,
        };
        return;
      }
      case "filter": {
        need(t.field);
        const values = column(t.field);
        const keep: number[] = [];
        for (let i = 0; i < current.rowCount; i++)
          if (matches(values[i] ?? null, t.operator, t.value)) keep.push(i);
        current = take(current, keep);
        return;
      }
      case "sort": {
        for (const s of t.by) need(s.field);
        const keys = t.by.map((s) => ({ values: column(s.field), desc: s.order === "desc" }));
        const index = Array.from({ length: current.rowCount }, (_, i) => i);
        index.sort((a, b) => {
          for (const k of keys) {
            const c = compare(k.values[a] ?? null, k.values[b] ?? null);
            if (c !== 0) return k.desc ? -c : c;
          }
          return a - b; // stable
        });
        current = take(current, index);
        return;
      }
      case "limit":
        current = sliceFrame(current, t.count);
        return;
      case "top": {
        need(t.field);
        need(t.by);
        const by = column(t.by);
        const empty = (i: number) => by[i] === null || by[i] === undefined;
        // Highest first, empty values last, ties in input order.
        const order = Array.from({ length: current.rowCount }, (_, i) => i).sort(
          (a, b) =>
            Number(empty(a)) - Number(empty(b)) || compare(by[b] ?? null, by[a] ?? null) || a - b,
        );
        const rest = order.slice(t.count);
        const kept = take(current, order.slice(0, t.count));
        if (rest.length === 0) {
          current = kept;
          return;
        }
        const numbers = rest.map((i) => by[i]).filter((v): v is number => typeof v === "number");
        const other: Row = {
          [t.field]: t.other ?? "Other",
          [t.by]: numbers.length ? numbers.reduce((sum, n) => sum + n, 0) : null,
        };
        const columns = Object.fromEntries(
          kept.fields.map((f) => [
            f.name,
            [...(kept.columns[f.name] ?? []), other[f.name] ?? null],
          ]),
        );
        // Categories become text with the label, so charts keep one category type.
        columns[t.field] = (columns[t.field] ?? []).map((v) =>
          v === null || v === undefined ? null : String(v),
        );
        current = {
          // Other columns are empty on the merged row.
          fields: kept.fields.map((f) =>
            f.name === t.field || f.name === t.by
              ? { name: f.name, ...inferType(columns[f.name] ?? []) }
              : { ...f, nullable: true },
          ),
          columns,
          rowCount: kept.rowCount + 1,
        };
        return;
      }
      case "bin":
        need(t.field);
        for (const m of t.measures ?? []) if (m.field) need(m.field);
        current = bin(current, t, index);
        return;
      case "calculate": {
        const expression = parseExpression(t.expression);
        const inputs = [...expressionFields(expression)].map((f) => {
          need(f);
          return [f, column(f)] as const;
        });
        // One reused object holding only the fields the expression reads.
        const scope: Row = {};
        const values = new Array<unknown>(current.rowCount);
        for (let i = 0; i < current.rowCount; i++) {
          for (const [f, c] of inputs) scope[f] = c[i] ?? null;
          values[i] = evaluateExpression(expression, scope) ?? null;
        }
        // The new value's type is inferred; it goes last, replacing a field of the same name.
        const { [t.as]: _replaced, ...columns } = current.columns;
        current = {
          fields: [
            ...current.fields.filter((f) => f.name !== t.as),
            { name: t.as, ...inferType(values) },
          ],
          columns: { ...columns, [t.as]: values },
          rowCount: current.rowCount,
        };
        return;
      }
    }
    let rows: Row[] = toRows(current);
    let hints = current.fields;
    switch (t.type) {
      case "rename":
        Object.keys(t.fields).forEach(need);
        rows = rows.map((r) =>
          Object.fromEntries(Object.entries(r).map(([k, v]) => [t.fields[k] ?? k, v])),
        );
        hints = current.fields.map((f) => ({ ...f, name: t.fields[f.name] ?? f.name }));
        break;
      case "aggregate": {
        t.groupBy.forEach(need);
        for (const m of t.measures) if (m.field) need(m.field);
        const groups = new Map<string, Row[]>();
        for (const r of rows) {
          const key = JSON.stringify(t.groupBy.map((g) => r[g] ?? null));
          const group = groups.get(key);
          if (group) group.push(r);
          else groups.set(key, [r]);
        }
        if (t.groupBy.length === 0 && groups.size === 0) groups.set("[]", []);
        rows = [...groups.values()].map((group) => {
          const out: Row = {};
          for (const g of t.groupBy) out[g] = group[0]?.[g] ?? null;
          for (const m of t.measures) {
            out[m.as] = m.field
              ? aggregate(
                  group.map((r) => r[m.field as string]),
                  m.operation,
                )
              : group.length;
          }
          return out;
        });
        hints = current.fields.filter((f) => t.groupBy.includes(f.name));
        break;
      }
      case "join": {
        const other = context.datasets?.[t.dataset];
        if (!other) throw new Error(`Transform ${index}: dataset "${t.dataset}" was not loaded.`);
        const otherNames = other.fields.map((f) => f.name);
        for (const k of t.on) {
          need(k.left);
          if (!otherNames.includes(k.right)) throw new TransformError(index, k.right, otherNames);
        }
        const keys = new Set(t.on.map((k) => k.right));
        const taken = t.fields ?? otherNames.filter((n) => !keys.has(n));
        for (const f of taken)
          if (!otherNames.includes(f)) throw new TransformError(index, f, otherNames);
        // Names already on this side get the other dataset's id as a suffix.
        const output = taken.map((f) => [f, names.includes(f) ? `${f}_${t.dataset}` : f] as const);
        const keyOf = (r: Row, side: "left" | "right") => {
          const values = t.on.map((k) => r[k[side]]);
          // Like SQL, null keys never match.
          return values.some((v) => v === null || v === undefined) ? null : JSON.stringify(values);
        };
        const byKey = new Map<string, Row[]>();
        for (const r of toRows(other)) {
          const key = keyOf(r, "right");
          if (key === null) continue;
          const list = byKey.get(key);
          if (list) list.push(r);
          else byKey.set(key, [r]);
        }
        const limit = context.maxRows ?? Number.POSITIVE_INFINITY;
        const joined: Row[] = [];
        for (const r of rows) {
          const key = keyOf(r, "left");
          const matches = key === null ? undefined : byKey.get(key);
          if (matches) {
            for (const m of matches)
              joined.push({
                ...r,
                ...Object.fromEntries(output.map(([f, as]) => [as, m[f] ?? null])),
              });
          } else if (t.how === "left") {
            joined.push({ ...r, ...Object.fromEntries(output.map(([, as]) => [as, null])) });
          }
          if (joined.length > limit) throw new JoinTooLargeError(index, limit);
        }
        rows = joined;
        hints = [
          ...current.fields,
          ...output.flatMap(([f, as]) =>
            other.fields.filter((x) => x.name === f).map((x) => ({ ...x, name: as })),
          ),
        ];
        break;
      }
    }
    current = fromRows(rows, hints);
  });
  return current;
}
