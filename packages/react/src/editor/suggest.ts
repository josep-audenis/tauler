import {
  autoTitle,
  bindingName,
  type ChannelDefinition,
  type Command,
  type DashboardDocument,
  type EncodingChannel,
  type EncodingType,
  type WidgetDefinition,
  type WidgetRegistry,
} from "@tauler/core";
import type { DataFrame, LogicalType } from "@tauler/data";
import type { FieldInfo } from "../bindings.js";

export function encodingTypeOf(type: LogicalType): EncodingType {
  if (type === "date" || type === "timestamp") return "temporal";
  if (type === "integer" || type === "number") return "quantitative";
  return "nominal";
}

/** Field names that say what a channel holds. The default map has countries. */
const FIELD_HINTS: Record<string, RegExp> = {
  location: /country/i,
  latitude: /(^|_)lat(_|$)|latitude/i,
  longitude: /(^|_)(lon|lng|long)(_|$)|longitude/i,
  from: /(^|_)from(_|$)|source|origin/i,
  to: /(^|_)to(_|$)|target|dest/i,
  start: /start|begin|from/i,
  end: /end|expir|until|due/i,
  open: /open(?!.*interest)/i,
  high: /high/i,
  low: /(^|[^A-Za-z])(low|LOW)|Low/,
  close: /close/i,
};

/**
 * Bind each required channel to the first unused field whose type it accepts, preferring time for
 * x. A new chart shows something immediately; the user (or agent) refines it in the field wells.
 */
export function suggestEncoding(
  def: WidgetDefinition,
  frame: DataFrame | undefined,
  info?: FieldInfo,
): Record<string, EncodingChannel> {
  if (!frame) return {};
  const used = new Set<string>();
  const encoding: Record<string, EncodingChannel> = {};
  for (const [channel, spec] of Object.entries(def.channels)) {
    if (!spec.required && !(def.type === "kpi" && channel === "date")) continue;
    const accepts = spec.accepts ?? ["nominal", "ordinal", "quantitative", "temporal"];
    const candidates = frame.fields.filter(
      (f) => !used.has(f.name) && accepts.includes(encodingTypeOf(f.type)),
    );
    // Lines and scatters read time on x; bars, pies and heatmaps compare categories.
    const preferred: EncodingType[] =
      channel === "x" && ["line-chart", "area-chart", "scatter-chart"].includes(def.type)
        ? ["temporal"]
        : ["x", "category", "location", "label"].includes(channel)
          ? ["nominal"]
          : def.type === "heatmap" && channel !== "values"
            ? ["nominal", "temporal"]
            : [];
    const hint = FIELD_HINTS[channel];
    const hinted = hint && candidates.find((f) => hint.test(f.name));
    // Any other number would be a wrong place or price.
    if (!hinted && ["latitude", "longitude", "open", "high", "low", "close"].includes(channel))
      continue;
    const pick =
      hinted ??
      preferred.flatMap((t) => candidates.filter((f) => encodingTypeOf(f.type) === t))[0] ??
      candidates[0];
    if (pick) {
      used.add(pick.name);
      encoding[channel] = bindField(pick.name, info);
    }
  }
  const x = encoding.x?.field;
  if (
    x &&
    def.channels.series &&
    (def.type === "line-chart" || def.type === "area-chart") &&
    frame.fields.some((f) => f.name === x && encodingTypeOf(f.type) === "temporal")
  ) {
    const group = frame.fields.find(
      (f) => !used.has(f.name) && f.type === "string" && separatesDates(frame, x, f.name),
    );
    if (group) encoding.series = bindField(group.name, info);
  }
  return encoding;
}

// A complete breakdown like month × region needs separate lines to avoid connecting
// multiple values at the same instant. Leave sparse or ambiguous datasets alone.
function separatesDates(frame: DataFrame, x: string, category: string) {
  const groups = new Map<string, Set<unknown>>();
  const dates = new Set<unknown>();
  for (let i = 0; i < frame.rowCount; i++) {
    const name = frame.columns[category]?.[i];
    const date = frame.columns[x]?.[i];
    if (typeof name !== "string" || !name || typeof date !== "string") return false;
    let seen = groups.get(name);
    if (!seen) {
      seen = new Set();
      groups.set(name, seen);
      if (groups.size > 6) return false;
    }
    if (seen.has(date)) return false;
    seen.add(date);
    dates.add(date);
  }
  return groups.size > 1 && dates.size > 1 && groups.size * dates.size === frame.rowCount;
}

/** The title a channel gets from its field's label, which says how the field is grouped. */
const labelTitle = (binding: EncodingChannel, info: FieldInfo | undefined) => {
  const label = info?.[binding.field]?.label;
  return label && bindingName(label, binding);
};

/**
 * A channel bound to `field`, titled with the field's label, so that charts and automatic titles
 * show it. Keeps the rest of the `previous` channel, but not a title that was the old field's label.
 */
export function bindField(
  field: string,
  info: FieldInfo | undefined,
  previous?: EncodingChannel,
  previousInfo = info,
): EncodingChannel {
  const { title, ...rest } = previous ?? {};
  const typed = previous && title !== labelTitle(previous, previousInfo) ? title : undefined;
  return withTitle({ ...rest, field }, typed ?? labelTitle({ ...rest, field }, info));
}

const withTitle = ({ title: _, ...binding }: EncodingChannel, title: string | undefined) =>
  title === undefined ? binding : { ...binding, title };

type Settings = Pick<EncodingChannel, "timeUnit" | "aggregate">;

/** The binding with other settings (undefined: none), and the title of its label to match. */
export function bindSettings(
  binding: EncodingChannel,
  settings: { [K in keyof Settings]: Settings[K] | undefined },
  info: FieldInfo | undefined,
): EncodingChannel {
  const { timeUnit, aggregate, ...rest } = { ...binding, ...settings };
  const next = {
    ...rest,
    ...(timeUnit ? { timeUnit } : {}),
    ...(aggregate ? { aggregate } : {}),
  };
  return withTitle(
    next,
    binding.title === labelTitle(binding, info) ? labelTitle(next, info) : binding.title,
  );
}

/** `binding` with settings that suit a field of this type: periods of dates, counts of the rest. */
export function fitSettings(
  binding: EncodingChannel,
  channel: ChannelDefinition,
  type: LogicalType | undefined,
  info: FieldInfo | undefined,
): EncodingChannel {
  if (!type) return binding;
  const kind = encodingTypeOf(type);
  return bindSettings(
    binding,
    {
      timeUnit: kind === "temporal" && channel.timeUnit ? binding.timeUnit : undefined,
      aggregate: channel.aggregate
        ? (binding.aggregate ?? (kind === "quantitative" ? undefined : "countDistinct"))
        : undefined,
    },
    info,
  );
}

/**
 * Fields in groups for pickers: groups in order of first appearance, then fields without a
 * group under `undefined` (listed last).
 */
export function groupFields<F extends { name: string }>(
  fields: readonly F[],
  info: FieldInfo | undefined,
): [string | undefined, F[]][] {
  const groups = new Map<string | undefined, F[]>();
  for (const f of fields) {
    const group = info?.[f.name]?.group;
    groups.set(group, [...(groups.get(group) ?? []), f]);
  }
  const loose = groups.get(undefined);
  groups.delete(undefined);
  return [...groups, ...(loose ? ([[undefined, loose]] as [undefined, F[]][]) : [])];
}

/** Merge patch of one level, like widget.update: null removes a key. */
function mergePatch(base: unknown, patch: unknown): Record<string, unknown> | undefined {
  if (patch === undefined) return base as Record<string, unknown> | undefined;
  if (patch === null) return undefined;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown> | undefined) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out;
}

/**
 * Keeps a generated title in step with a widget's fields: a `widget.update` or
 * `widget.setEncoding` that changes data but not the title is followed by the new automatic
 * title, as long as the current title is the automatic one (or the type's name). A title the user
 * typed is never touched.
 */
export function followAutoTitle(
  doc: DashboardDocument,
  command: Command,
  registry: WidgetRegistry,
): Command[] {
  const payload = command.payload as {
    id: string;
    changes?: Record<string, unknown>;
    channel?: string;
    value?: unknown;
  };
  const changes =
    command.type === "widget.update"
      ? (payload.changes ?? {})
      : command.type === "widget.setEncoding" && payload.channel
        ? { encoding: { [payload.channel]: payload.value } }
        : undefined;
  const before = doc.widgets[payload.id];
  if (!changes || !before?.title || "title" in changes) return [command];
  if (before.title !== autoTitle(before) && before.title !== registry.get(before.type)?.displayName)
    return [command];
  const dataset = "dataset" in changes ? (changes.dataset ?? undefined) : before.dataset;
  const title = autoTitle({
    type: before.type,
    dataset: dataset as string | undefined,
    encoding: mergePatch(before.encoding, changes.encoding) as typeof before.encoding,
    options: mergePatch(before.options, changes.options) as typeof before.options,
  });
  if (!title || title === before.title) return [command];
  return [command, { type: "widget.update", payload: { id: payload.id, changes: { title } } }];
}
