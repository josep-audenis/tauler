import { z } from "zod";
import { defineAdapter } from "../adapter.js";
import { fromRows, type Row } from "../frame.js";

/** Refuse JSON bodies larger than this: the whole body is parsed in memory. */
export const JSON_MAX_BYTES = 50 * 1024 * 1024;

const ConfigSchema = z.union([
  z.strictObject({ data: z.unknown() }),
  z.strictObject({ url: z.string().min(1), headers: z.record(z.string(), z.string()).optional() }),
]);
const QuerySchema = z.strictObject({
  /** Dot path to an array of objects inside the JSON value, e.g. "data.items". Empty: the root. */
  path: z.string().optional(),
});

export type JsonConfig = z.infer<typeof ConfigSchema>;

/** Read a response body as JSON, refusing bodies over JSON_MAX_BYTES. */
export async function readJson(response: Response, what: string): Promise<unknown> {
  if (!response.ok) throw new Error(`Fetching ${what} failed: HTTP ${response.status}.`);
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > JSON_MAX_BYTES)
    throw new Error(`${what} is ${length} bytes; limit is ${JSON_MAX_BYTES}.`);
  const text = await response.text();
  if (text.length > JSON_MAX_BYTES) throw new Error(`${what} exceeds ${JSON_MAX_BYTES} bytes.`);
  return JSON.parse(text) as unknown;
}

function resolvePath(value: unknown, path: string | undefined): unknown {
  if (!path) return value;
  let current = value;
  for (const key of path.split(".")) {
    if (typeof current !== "object" || current === null || !Object.hasOwn(current, key)) {
      throw new Error(`Path "${path}" not found at "${key}".`);
    }
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

export function rowsAt(value: unknown, path: string | undefined): Row[] {
  const target = resolvePath(value, path);
  if (!Array.isArray(target)) throw new Error(`Value at path "${path ?? ""}" is not an array.`);
  return target.map((item) =>
    typeof item === "object" && item !== null && !Array.isArray(item)
      ? (item as Row)
      : { value: item },
  );
}

/** Arrays found in a JSON value, at most `depth` levels down, as discoverable collections. */
function findArrays(value: unknown, prefix: string, depth: number): string[] {
  if (Array.isArray(value)) return [prefix];
  if (depth === 0 || typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) =>
    findArrays(v, prefix ? `${prefix}.${k}` : k, depth - 1),
  );
}

/**
 * JSON documents: inline (`{ data }`) or fetched (`{ url }`). The URL comes from the host's
 * connection config, never from the dashboard document. For APIs whose path or parameters vary per
 * dataset, use the `rest` adapter, which pins every request to a configured base URL.
 */
export const jsonAdapter = defineAdapter({
  id: "json",
  displayName: "JSON",
  capabilities: {
    schemaDiscovery: true,
    nativeQueries: false,
    filtering: false,
    aggregation: false,
    pagination: false,
    streaming: false,
  },
  configSchema: ConfigSchema,
  querySchema: QuerySchema,
  async connect(config: JsonConfig, { signal }) {
    if ("data" in config) return { value: config.data };
    const response = await fetch(config.url, {
      signal,
      ...(config.headers ? { headers: config.headers } : {}),
    });
    return { value: await readJson(response, "JSON") };
  },
  async discover({ value }) {
    return {
      collections: findArrays(value, "", 3).map((path) => {
        const frame = fromRows(rowsAt(value, path));
        return {
          name: path || "(root)",
          query: path ? { path } : {},
          fields: frame.fields,
          rowCount: frame.rowCount,
        };
      }),
    };
  },
  async query({ value }, { path }, { maxRows }) {
    return fromRows(rowsAt(value, path).slice(0, maxRows));
  },
});
