import type { AggregateOperation, ComparisonOperator, Transform } from "@tauler/core";
import { type DataFrame, fromRows, type Row, toRows } from "./frame.js";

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

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1; // nulls last
  if (b === null || b === undefined) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a) < String(b) ? -1 : 1;
}

function matches(value: unknown, operator: ComparisonOperator, operand: unknown): boolean {
  switch (operator) {
    case "eq":
      return value === operand;
    case "neq":
      return value !== operand;
    case "in":
      return Array.isArray(operand) && operand.includes(value);
    case "isNull":
      return value === null || value === undefined;
    case "notNull":
      return value !== null && value !== undefined;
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

// shortcut: row-based, in memory, single-threaded. Fine for MVP-sized results; push work to the
// source or DuckDB (roadmap phase 7) when profiling says so.
export function applyTransforms(frame: DataFrame, transforms: readonly Transform[]): DataFrame {
  let current = frame;
  transforms.forEach((t, index) => {
    const names = current.fields.map((f) => f.name);
    const need = (field: string) => {
      if (!names.includes(field)) throw new TransformError(index, field, names);
    };
    let rows: Row[] = toRows(current);
    let hints = current.fields;
    switch (t.type) {
      case "select":
        t.fields.forEach(need);
        rows = rows.map((r) => Object.fromEntries(t.fields.map((f) => [f, r[f]])));
        hints = t.fields.flatMap((f) => current.fields.filter((x) => x.name === f));
        break;
      case "rename":
        Object.keys(t.fields).forEach(need);
        rows = rows.map((r) =>
          Object.fromEntries(Object.entries(r).map(([k, v]) => [t.fields[k] ?? k, v])),
        );
        hints = current.fields.map((f) => ({ ...f, name: t.fields[f.name] ?? f.name }));
        break;
      case "filter":
        need(t.field);
        rows = rows.filter((r) => matches(r[t.field], t.operator, t.value));
        break;
      case "sort":
        for (const s of t.by) need(s.field);
        rows = rows
          .map((r, i) => ({ r, i }))
          .sort((a, b) => {
            for (const s of t.by) {
              const c = compare(a.r[s.field], b.r[s.field]);
              if (c !== 0) return s.order === "desc" ? -c : c;
            }
            return a.i - b.i; // stable
          })
          .map(({ r }) => r);
        break;
      case "limit":
        rows = rows.slice(0, t.count);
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
    }
    current = fromRows(rows, hints);
  });
  return current;
}
