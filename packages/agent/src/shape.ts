import { AxisSchema, ColorRuleSchema, NumberFormatSchema, styleJsonSchema } from "@tauler/core";
import { z } from "zod";

/**
 * A JSON Schema written as a TypeScript type: what a model needs to write the value, in a
 * fraction of the characters. Limits and descriptions are left to the full schema.
 */
export function shape(schema: unknown): string {
  const s = (schema ?? {}) as Record<string, unknown>;
  if (s.mergePatchOf) return `patch of ${shape(s.mergePatchOf)}`;
  if (Array.isArray(s.enum)) return s.enum.map((v) => JSON.stringify(v)).join("|");
  if ("const" in s) return JSON.stringify(s.const);
  const union = unionOf(s);
  if (union) return [...new Set(union.map(shape))].join("|");
  if (s.type === "array") {
    const items = (s.items ?? {}) as Record<string, unknown>;
    return items.enum || unionOf(items) ? `(${shape(items)})[]` : `${shape(items)}[]`;
  }
  if (s.type === "object") {
    const properties = Object.entries((s.properties ?? {}) as Record<string, unknown>);
    if (properties.length === 0) {
      const values = s.additionalProperties;
      return typeof values === "object" ? `{[key]: ${shape(values)}}` : "{}";
    }
    const required = new Set((s.required ?? []) as string[]);
    return `{${properties.map(([k, v]) => `${k}${required.has(k) ? "" : "?"}: ${shape(v)}`).join(", ")}}`;
  }
  return typeof s.type === "string" ? s.type : "any";
}

function unionOf(s: Record<string, unknown>): unknown[] | undefined {
  const union = s.anyOf ?? s.oneOf;
  return Array.isArray(union) ? union : undefined;
}

let shared: Record<string, string> | undefined;

/** What many widget types have in common, by the name `widgetShape` writes for it. */
export function sharedShapes(): Record<string, string> {
  if (!shared) {
    const of = (schema: z.ZodType) => shape(z.toJSONSchema(schema, { io: "input" }));
    const Format = of(NumberFormatSchema);
    shared = {
      Format,
      Axis: of(AxisSchema("")).replaceAll(Format, "Format"),
      ColorRule: of(ColorRuleSchema),
      style: shape(styleJsonSchema()),
    };
  }
  return shared;
}

/** A widget type's options as `shape` writes them, with the shared parts by name. */
export function optionsShape(schema: unknown): string {
  const { Format = "", Axis = "", ColorRule = "" } = sharedShapes();
  return shape(schema)
    .replaceAll(Format, "Format")
    .replaceAll(Axis, "Axis")
    .replaceAll(ColorRule, "ColorRule");
}
