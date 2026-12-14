import { z } from "zod";
import { defineAdapter } from "../adapter.js";
import { fromRows } from "../frame.js";
import { readJson, rowsAt } from "./json.js";

const ConfigSchema = z.strictObject({
  /** Every request stays under this URL (same origin, path prefix). Set by the host, never by documents. */
  baseUrl: z.url({ protocol: /^https?$/ }),
  headers: z.record(z.string(), z.string()).optional(),
});

const QuerySchema = z.strictObject({
  /** Path relative to `baseUrl`, e.g. "orders" or "v2/orders". Cannot leave `baseUrl`. */
  path: z.string().max(2000).default(""),
  /** Query-string parameters; null (an unset variable) is left out, lists are comma-joined. */
  params: z
    .record(
      z.string(),
      z.union([
        z.string(),
        z.number(),
        z.boolean(),
        z.null(),
        z.array(z.union([z.string(), z.number(), z.boolean()])),
      ]),
    )
    .optional(),
  /** Dot path to the array of records in the response, e.g. "data.items". Empty: the root. */
  select: z.string().optional(),
});

export type RestConfig = z.infer<typeof ConfigSchema>;
export type RestQuery = z.input<typeof QuerySchema>;

/**
 * Resolve a dataset's path against the configured base URL. Documents choose the path, so this is
 * the SSRF boundary: the result must keep the base origin and stay under the base path, after the
 * URL parser has normalized `..`, `%2e%2e`, `//host` and backslashes.
 */
export function restUrl(baseUrl: string, path: string, params?: RestQuery["params"]): URL {
  const base = new URL(baseUrl);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const url = new URL(path.replace(/^[/\\]+/, ""), base);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || url.username) {
    throw new Error(`Path "${path}" leaves the configured base URL.`);
  }
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== null)
      url.searchParams.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  return url;
}

/** JSON HTTP APIs under one base URL; each dataset picks a path, query parameters and a record array. */
export const restAdapter = defineAdapter({
  id: "rest",
  displayName: "REST API",
  capabilities: {
    schemaDiscovery: false,
    nativeQueries: true,
    filtering: false,
    aggregation: false,
    pagination: false,
    streaming: false,
  },
  configSchema: ConfigSchema,
  querySchema: QuerySchema,
  async connect(config: RestConfig) {
    restUrl(config.baseUrl, "");
    return config;
  },
  async query(config, { path, params, select }, { signal, maxRows }) {
    const url = restUrl(config.baseUrl, path, params);
    // Redirects could leave the base URL, so they are errors rather than followed.
    const response = await fetch(url, {
      signal,
      redirect: "error",
      headers: { accept: "application/json", ...config.headers },
    });
    return fromRows(rowsAt(await readJson(response, url.pathname), select).slice(0, maxRows));
  },
});
