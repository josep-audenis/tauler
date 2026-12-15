import { readFile } from "node:fs/promises";
import { createDashboard } from "@tauler/core";
import { z } from "zod";

/** Every tool the MCP server can offer (the data tools only with data access). */
export const MCP_TOOLS = [
  "inspect_document",
  "get_document",
  "list_widget_types",
  "list_commands",
  "execute",
  "undo",
  "redo",
  "preview_dataset",
  "describe_source",
] as const;

const Rule = z.strictObject({
  /** Only these are permitted (when given). */
  allow: z.array(z.string().min(1)).optional(),
  /** Never permitted; wins over `allow`. */
  deny: z.array(z.string().min(1)).optional(),
});

/**
 * What an agent may do through the MCP server. Tools that are not permitted are not offered at
 * all; command types that are not permitted are refused in `execute`, dry runs included.
 * Patterns are exact names, `prefix.*` (e.g. `source.*`) or `*`.
 */
export const McpPolicySchema = z.strictObject({
  /** Refuse every change: `execute` only accepts dry runs; undo and redo are refused. */
  readOnly: z.boolean().optional(),
  tools: Rule.optional(),
  commands: Rule.optional(),
});
export type McpPolicy = z.infer<typeof McpPolicySchema>;
export type PolicyRule = z.infer<typeof Rule>;

const matches = (pattern: string, name: string) =>
  pattern === "*" ||
  pattern === name ||
  (pattern.endsWith(".*") && name.startsWith(pattern.slice(0, -1)));

/** True when `rule` lets `name` through: not denied, and allowed if there is an allow list. */
export function permits(rule: PolicyRule | undefined, name: string): boolean {
  if (rule?.deny?.some((p) => matches(p, name))) return false;
  return rule?.allow ? rule.allow.some((p) => matches(p, name)) : true;
}

/**
 * Parse and check a policy. Names that match nothing are errors, not silently ignored: a typo
 * in a deny list must not leave the thing it meant to block allowed.
 */
export function parsePolicy(raw: unknown): McpPolicy {
  const parsed = McpPolicySchema.safeParse(raw);
  if (!parsed.success)
    throw new Error(
      `Invalid MCP policy: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`,
    );
  const commandTypes = [...createDashboard({ title: "x" }).commands.keys()];
  const check = (rule: PolicyRule | undefined, names: readonly string[], what: string) => {
    for (const pattern of [...(rule?.allow ?? []), ...(rule?.deny ?? [])])
      if (!names.some((name) => matches(pattern, name)))
        throw new Error(`Invalid MCP policy: "${pattern}" matches no ${what}.`);
  };
  check(parsed.data.tools, MCP_TOOLS, "tool");
  check(parsed.data.commands, commandTypes, "command type");
  return parsed.data;
}

export async function loadPolicy(path: string): Promise<McpPolicy> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read MCP policy ${path}: ${(error as Error).message}`);
  }
  return parsePolicy(raw);
}
