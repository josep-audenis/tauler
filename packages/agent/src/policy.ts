import { createDashboard } from "@tauler/core";
import { z } from "zod";

/** Every tool a session can offer (the data tools only with a dataset provider). */
export const TOOL_NAMES = [
  "inspect_document",
  "get_document",
  "list_widget_types",
  "list_commands",
  "execute",
  "replace_document",
  "undo",
  "redo",
  "list_connections",
  "describe_source",
  "preview_dataset",
  "check_dashboard",
  "read_dashboard",
  "view_dashboard",
] as const;

const Rule = z.strictObject({
  /** Only these are permitted (when given). */
  allow: z.array(z.string().min(1)).optional(),
  /** Never permitted; wins over `allow`. */
  deny: z.array(z.string().min(1)).optional(),
});

/**
 * What an agent may do in a session. Tools that are not permitted are not offered at
 * all; command types that are not permitted are refused in `execute`, dry runs included.
 * Patterns are exact names, `prefix.*` (e.g. `source.*`) or `*`.
 */
export const AgentPolicySchema = z.strictObject({
  /** Refuse every change: `execute` only accepts dry runs; undo and redo are refused. */
  readOnly: z.boolean().optional(),
  tools: Rule.optional(),
  commands: Rule.optional(),
});
export type AgentPolicy = z.infer<typeof AgentPolicySchema>;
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
export function parsePolicy(raw: unknown): AgentPolicy {
  const parsed = AgentPolicySchema.safeParse(raw);
  if (!parsed.success)
    throw new Error(
      `Invalid agent policy: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`,
    );
  const commandTypes = [...createDashboard({ title: "x" }).commands.keys()];
  const check = (rule: PolicyRule | undefined, names: readonly string[], what: string) => {
    for (const pattern of [...(rule?.allow ?? []), ...(rule?.deny ?? [])])
      if (!names.some((name) => matches(pattern, name)))
        throw new Error(`Invalid agent policy: "${pattern}" matches no ${what}.`);
  };
  check(parsed.data.tools, TOOL_NAMES, "tool");
  check(parsed.data.commands, commandTypes, "command type");
  return parsed.data;
}
