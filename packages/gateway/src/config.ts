import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { GatewayOptions } from "./gateway.js";

/**
 * The gateway config file. Secrets stay out of it: any value may be `{ "$env": "NAME" }`, read
 * from the environment at startup.
 */
export const GatewayConfigSchema = z.strictObject({
  host: z.string().default("127.0.0.1"),
  port: z.int().min(0).max(65535).default(4280),
  /** Bearer tokens, or "none" (allowed only when listening on a loopback address). */
  auth: z.union([
    z.literal("none"),
    z.strictObject({ tokens: z.array(z.string().min(16)).min(1) }),
  ]),
  corsOrigins: z.array(z.string()).default([]),
  maxRows: z.int().positive().optional(),
  timeoutMs: z.int().positive().optional(),
  bodyLimit: z.int().positive().optional(),
  connections: z.record(
    z.string().regex(/^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/),
    z.strictObject({ adapter: z.string(), config: z.unknown() }),
  ),
});

export type GatewayConfig = z.output<typeof GatewayConfigSchema>;

/** Replace `{ "$env": "NAME" }` with the variable's value; missing variables are errors. */
export function resolveEnv(
  value: unknown,
  env: Record<string, string | undefined>,
  path = "",
): unknown {
  if (Array.isArray(value)) return value.map((v, i) => resolveEnv(v, env, `${path}/${i}`));
  if (typeof value !== "object" || value === null) return value;
  const keys = Object.keys(value);
  if (keys.length === 1 && keys[0] === "$env") {
    const name = (value as { $env: unknown }).$env;
    if (typeof name !== "string") throw new Error(`${path || "/"}: "$env" must name a variable.`);
    const resolved = env[name];
    if (resolved === undefined)
      throw new Error(`${path || "/"}: environment variable ${name} is not set.`);
    return resolved;
  }
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, resolveEnv(v, env, `${path}/${k}`)]),
  );
}

const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|localhost)$/;

export function parseGatewayConfig(
  raw: unknown,
  env: Record<string, string | undefined>,
): GatewayConfig {
  const parsed = GatewayConfigSchema.safeParse(resolveEnv(raw, env));
  if (!parsed.success) {
    // Paths and messages only: values may be secrets.
    throw new Error(
      `Invalid gateway config:\n- ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n- ")}`,
    );
  }
  if (parsed.data.auth === "none" && !LOOPBACK.test(parsed.data.host)) {
    throw new Error(
      `auth "none" is only allowed on a loopback host, not "${parsed.data.host}". Configure auth.tokens.`,
    );
  }
  return parsed.data;
}

export async function loadGatewayConfig(file: string, env = process.env): Promise<GatewayConfig> {
  return parseGatewayConfig(JSON.parse(await readFile(file, "utf8")), env);
}

export function gatewayOptions(config: GatewayConfig): Omit<GatewayOptions, "authorize"> {
  return {
    connections: config.connections,
    corsOrigins: config.corsOrigins,
    ...(config.maxRows ? { maxRows: config.maxRows } : {}),
    ...(config.timeoutMs ? { timeoutMs: config.timeoutMs } : {}),
    ...(config.bodyLimit ? { bodyLimit: config.bodyLimit } : {}),
  };
}
