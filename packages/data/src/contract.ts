import type { AnyAdapter } from "./adapter.js";
import type { DataFrame, LogicalType } from "./frame.js";
import { type StandardIssue, validateStandard } from "./standardSchema.js";

const TYPES = new Set<LogicalType>([
  "string",
  "integer",
  "number",
  "boolean",
  "date",
  "timestamp",
  "json",
  "null",
]);

/** Problems with a frame's shape: every adapter and transform must return frames that pass this. */
export function frameProblems(frame: DataFrame): string[] {
  const problems: string[] = [];
  const names = new Set<string>();
  for (const field of frame.fields) {
    if (names.has(field.name)) problems.push(`duplicate field "${field.name}"`);
    names.add(field.name);
    if (!TYPES.has(field.type))
      problems.push(`field "${field.name}" has unknown type "${field.type}"`);
    const column = frame.columns[field.name];
    if (!column) problems.push(`field "${field.name}" has no column`);
    else if (column.length !== frame.rowCount)
      problems.push(
        `column "${field.name}" has ${column.length} values, rowCount is ${frame.rowCount}`,
      );
    else if (!field.nullable && column.some((v) => v === null || v === undefined))
      problems.push(`field "${field.name}" is not nullable but has nulls`);
    else if (column.some((v) => v !== null && typeof v === "object" && field.type !== "json"))
      problems.push(`field "${field.name}" holds objects but is typed "${field.type}"`);
  }
  for (const name of Object.keys(frame.columns))
    if (!names.has(name)) problems.push(`column "${name}" has no field`);
  try {
    JSON.stringify(frame);
  } catch {
    problems.push("frame is not JSON-serializable");
  }
  return problems;
}

export interface ContractCase {
  /** Connection config, as a host's resolver would return it. */
  config: unknown;
  /** A query that returns at least two rows. */
  query: unknown;
  /** A query the adapter's querySchema must reject. */
  invalidQuery?: unknown;
}

/**
 * The adapter protocol as executable checks, for built-in and third-party adapters alike. Returns
 * failures (empty when the adapter conforms); call it from any test runner.
 */
export async function adapterContractProblems(
  adapter: AnyAdapter,
  c: ContractCase,
): Promise<string[]> {
  const problems: string[] = [];
  const check = (ok: boolean, message: string) => ok || problems.push(message);
  check(/^[a-z][a-z0-9-]*$/.test(adapter.id), `id "${adapter.id}" should be lowercase kebab-case`);
  const messages = (issues: readonly StandardIssue[]) => issues.map((i) => i.message).join("; ");
  const config = await validateStandard(adapter.configSchema, c.config);
  if (config.issues) return [...problems, `config rejected: ${messages(config.issues)}`];
  const query = await validateStandard(adapter.querySchema, c.query);
  if (query.issues) return [...problems, `query rejected: ${messages(query.issues)}`];
  if (c.invalidQuery !== undefined)
    check(
      (await validateStandard(adapter.querySchema, c.invalidQuery)).issues !== undefined,
      "invalid query was accepted",
    );

  const live = new AbortController();
  const connection = await adapter.connect(config.value, { signal: live.signal });
  try {
    const frame = await adapter.query(connection, query.value, {
      signal: live.signal,
      maxRows: 1000,
    });
    problems.push(...frameProblems(frame).map((p) => `query: ${p}`));
    check(frame.rowCount >= 2, "contract query should return at least two rows");

    const one = await adapter.query(connection, query.value, { signal: live.signal, maxRows: 1 });
    check(one.rowCount <= 1, `maxRows 1 returned ${one.rowCount} rows`);

    const aborted = new AbortController();
    aborted.abort(new Error("contract: aborted"));
    const outcome = await adapter
      .query(connection, query.value, { signal: aborted.signal, maxRows: 10 })
      .then(
        () => "resolved",
        () => "rejected",
      );
    // Adapters that do no I/O may resolve; the engine discards results after abort either way.
    if (adapter.capabilities.nativeQueries)
      check(outcome === "rejected", "query with an aborted signal should reject");

    if (adapter.capabilities.schemaDiscovery) {
      check(
        typeof adapter.discover === "function",
        "schemaDiscovery is declared but discover() is missing",
      );
      const description = await adapter.discover?.(connection, {
        signal: live.signal,
        maxRows: 100,
      });
      for (const collection of description?.collections ?? []) {
        check(
          !(await validateStandard(adapter.querySchema, collection.query)).issues,
          `discovered "${collection.name}" query is not valid`,
        );
      }
    }
  } finally {
    await adapter.disconnect?.(connection);
  }
  return problems;
}
