import {
  type EncodingChannel,
  type EncodingType,
  generateId,
  type WidgetDefinition,
} from "@tauler/core";
import type { DataFrame, LogicalType } from "@tauler/data";

export function encodingTypeOf(type: LogicalType): EncodingType {
  if (type === "date" || type === "timestamp") return "temporal";
  if (type === "integer" || type === "number") return "quantitative";
  return "nominal";
}

/**
 * Bind each required channel to the first unused field whose type it accepts, preferring time for
 * x. A new chart shows something immediately; the user (or agent) refines it in the field wells.
 */
export function suggestEncoding(
  def: WidgetDefinition,
  frame: DataFrame | undefined,
): Record<string, EncodingChannel> {
  if (!frame) return {};
  const used = new Set<string>();
  const encoding: Record<string, EncodingChannel> = {};
  for (const [channel, spec] of Object.entries(def.channels)) {
    if (!spec.required) continue;
    const accepts = spec.accepts ?? ["nominal", "ordinal", "quantitative", "temporal"];
    const candidates = frame.fields.filter(
      (f) => !used.has(f.name) && accepts.includes(encodingTypeOf(f.type)),
    );
    // Lines and scatters read time on x; bars and pies compare categories.
    const preferred =
      channel === "x" && (def.type === "line-chart" || def.type === "scatter-chart")
        ? "temporal"
        : channel === "x" || channel === "category"
          ? "nominal"
          : undefined;
    const pick =
      (preferred && candidates.find((f) => encodingTypeOf(f.type) === preferred)) || candidates[0];
    if (pick) {
      used.add(pick.name);
      encoding[channel] = { field: pick.name };
    }
  }
  return encoding;
}

/** `base` itself when it is a valid, free id; otherwise the next `${base}-n`. */
export function friendlyId(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  const clean = base
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^[^A-Za-z]+/, "")
    .replace(/-+$/, "")
    .slice(0, 60);
  return clean && !set.has(clean) ? clean : generateId(clean || "item", set);
}
