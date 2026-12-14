/** Source-independent logical types. Values keep their JSON form; the type tells renderers how to read them. */
export type LogicalType =
  "string" | "integer" | "number" | "boolean" | "date" | "timestamp" | "json" | "null";

export interface Field {
  name: string;
  type: LogicalType;
  nullable: boolean;
}

/**
 * Normalized columnar result every widget consumes, whatever the source. Plain arrays for the MVP;
 * the shape (schema + named columns) maps one-to-one onto Apache Arrow tables if needed later.
 */
export interface DataFrame {
  fields: Field[];
  columns: Record<string, unknown[]>;
  rowCount: number;
  metadata?: Record<string, unknown>;
}

export type Row = Record<string, unknown>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

function typeOf(value: unknown): LogicalType {
  switch (typeof value) {
    case "boolean":
      return "boolean";
    case "number":
      return Number.isInteger(value) ? "integer" : "number";
    case "bigint":
      return "integer";
    case "string":
      return DATE.test(value) ? "date" : TIMESTAMP.test(value) ? "timestamp" : "string";
    default:
      return "json";
  }
}

/** Widen two observed types to one that holds both. */
function unify(a: LogicalType, b: LogicalType): LogicalType {
  if (a === b) return a;
  const pair = new Set([a, b]);
  if (pair.has("integer") && pair.has("number")) return "number";
  if (pair.has("date") && pair.has("timestamp")) return "timestamp";
  const textual: LogicalType[] = ["string", "date", "timestamp"];
  if (textual.includes(a) && textual.includes(b)) return "string";
  return "json";
}

export function inferType(values: readonly unknown[]): { type: LogicalType; nullable: boolean } {
  let type: LogicalType | undefined;
  let nullable = false;
  for (const value of values) {
    if (
      value === null ||
      value === undefined ||
      (typeof value === "number" && Number.isNaN(value))
    ) {
      nullable = true;
      continue;
    }
    const t = typeOf(value);
    type = type === undefined ? t : unify(type, t);
  }
  return { type: type ?? "null", nullable };
}

/**
 * Build a frame from row objects. Columns appear in first-seen key order; missing keys become null.
 * `hints` supply types for columns with no non-null values (e.g. after a filter emptied them).
 */
export function fromRows(rows: readonly Row[], hints: readonly Field[] = []): DataFrame {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const hint of hints) {
    seen.add(hint.name);
    names.push(hint.name);
  }
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        names.push(key);
      }
    }
  }
  const hinted = new Map(hints.map((h) => [h.name, h]));
  const columns: Record<string, unknown[]> = {};
  const fields: Field[] = [];
  for (const name of names) {
    const column = rows.map((row) => (row[name] === undefined ? null : row[name]));
    columns[name] = column;
    const inferred = inferType(column);
    const hint = hinted.get(name);
    fields.push({
      name,
      type: inferred.type === "null" && hint ? hint.type : inferred.type,
      nullable: inferred.nullable || (hint?.nullable ?? false),
    });
  }
  return { fields, columns, rowCount: rows.length };
}

export function toRows(frame: DataFrame): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < frame.rowCount; i++) {
    const row: Row = {};
    for (const field of frame.fields) row[field.name] = frame.columns[field.name]?.[i] ?? null;
    rows.push(row);
  }
  return rows;
}

export function sliceFrame(frame: DataFrame, count: number): DataFrame {
  if (count >= frame.rowCount) return frame;
  const columns = Object.fromEntries(
    Object.entries(frame.columns).map(([k, v]) => [k, v.slice(0, count)]),
  );
  return { ...frame, columns, rowCount: count };
}
