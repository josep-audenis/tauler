import { z } from "zod";
import { ThemeSchema } from "./format.js";
import { fail, pointer } from "./issues.js";
import {
  type DashboardDocument,
  DatasetSchema,
  EncodingChannelSchema,
  IdSchema,
  MetadataSchema,
  PageSchema,
  SourceSchema,
  VariableSchema,
  WidgetSchema,
} from "./schema.js";
import { overlaps } from "./validate.js";
import { pageOf } from "./variables.js";
import type { WidgetRegistry } from "./widgets.js";

export interface CommandContext {
  widgets: WidgetRegistry;
  /** An id not in `taken`, for what is added without one. */
  newId: (base: string, taken: Iterable<string>) => string;
}

/**
 * A validated, deterministic document mutation. `apply` mutates a private draft (the engine
 * clones before and validates after), throws CommandError via `fail()` on invalid targets, and
 * may return a JSON result such as a generated id.
 */
export interface CommandDefinition<S extends z.ZodType = z.ZodType> {
  type: string;
  description: string;
  payload: S;
  apply(draft: DashboardDocument, payload: z.output<S>, ctx: CommandContext): unknown;
}

export function defineCommand<S extends z.ZodType>(
  def: CommandDefinition<S>,
): CommandDefinition<S> {
  return def;
}

/** RFC 7386 JSON Merge Patch: objects merge recursively, `null` deletes a key, anything else replaces. */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isPlainObject(patch)) return patch;
  const result: Record<string, unknown> = isPlainObject(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];
    else result[key] = mergePatch(result[key], value);
  }
  return result;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Smallest `${base}-${n}` (n ≥ 1) not in `taken`. Deterministic, so replays give the same ids. */
export function generateId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const stem = base.replace(/[^A-Za-z0-9_-]/g, "-").replace(/^[^A-Za-z]+/, "") || "item";
  for (let n = 1; ; n++) {
    const id = `${stem.slice(0, 56)}-${n}`;
    if (!used.has(id)) return id;
  }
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

function requireEntry<T>(record: Record<string, T>, id: string, kind: string, section: string): T {
  const entry = record[id];
  if (entry === undefined) {
    fail("NOT_FOUND", `${kind} "${id}" does not exist.`, pointer(section, id), {
      available: Object.keys(record),
    });
  }
  return entry;
}

function requireAbsent(
  record: Record<string, unknown>,
  id: string,
  kind: string,
  section: string,
): void {
  if (id in record) fail("ALREADY_EXISTS", `${kind} "${id}" already exists.`, pointer(section, id));
}

/** Layout items on a page (live references, so callers can move them). */
function itemsOn(doc: DashboardDocument, page: string | undefined) {
  return doc.layout.items.filter((item) => pageOf(doc, item) === page);
}

function bottom(doc: DashboardDocument, page = doc.pages?.[0]?.id): number {
  return itemsOn(doc, page).reduce((max, item) => Math.max(max, item.y + item.h), 0);
}

/** Give every item an explicit page before pages are reordered, so none changes page silently. */
function pinPages(draft: DashboardDocument) {
  const first = draft.pages?.[0]?.id;
  if (first) for (const item of draft.layout.items) item.page ??= first;
}

function pageIndex(draft: DashboardDocument, id: string): number {
  const index = (draft.pages ?? []).findIndex((p) => p.id === id);
  if (index < 0)
    fail("NOT_FOUND", `Page "${id}" does not exist.`, "/payload/id", {
      availablePages: (draft.pages ?? []).map((p) => p.id),
    });
  return index;
}

/**
 * Move every item overlapping `moved` below it, cascading, so a drop never fails on overlap.
 * Items are pushed in top-to-bottom order; the moved item keeps its position.
 */
export function pushOverlaps(
  items: { widgetId: string; x: number; y: number; w: number; h: number }[],
  movedId: string,
): void {
  const settled = items.filter((i) => i.widgetId === movedId);
  const rest = items.filter((i) => i.widgetId !== movedId).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const item of rest) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const fixed of settled) {
        if (overlaps(item, fixed)) {
          item.y = fixed.y + fixed.h;
          moved = true;
        }
      }
    }
    settled.push(item);
  }
}

function layoutItem(doc: DashboardDocument, widgetId: string) {
  requireEntry(doc.widgets, widgetId, "Widget", "widgets");
  const item = doc.layout.items.find((i) => i.widgetId === widgetId);
  if (!item)
    fail("NOT_FOUND", `Widget "${widgetId}" has no layout item.`, pointer("widgets", widgetId));
  return item;
}

/** What each merge patch is applied to, so `describeCommands` can say what it may hold. */
const patchTargets = new WeakMap<z.core.$ZodType, z.ZodType>();

/** Changes are a JSON Merge Patch: omitted keys stay, `null` removes optional keys. */
const patchOf = <S extends z.ZodObject>(schema: S) => {
  const patch = z
    .record(z.string(), z.json())
    .refine((p) => Object.keys(p).every((k) => k in schema.shape), {
      message: `allowed keys: ${Object.keys(schema.shape).join(", ")}`,
    });
  patchTargets.set(patch, schema);
  return patch;
};

/** "error" (default): overlapping drops fail. "push": overlapped widgets move down, like an editor drag. */
const Collision = z.enum(["error", "push"]).optional();

const Position = z.strictObject({
  x: z.int().min(0).optional(),
  y: z.int().min(0).optional(),
  w: z.int().min(1).optional(),
  h: z.int().min(1).optional(),
});

export const builtinCommands = {
  "dashboard.updateMetadata": defineCommand({
    type: "dashboard.updateMetadata",
    description: "Change title and/or description (merge patch).",
    payload: patchOf(MetadataSchema),
    apply(draft, patch) {
      draft.metadata = mergePatch(draft.metadata, patch) as DashboardDocument["metadata"];
    },
  }),

  "source.add": defineCommand({
    type: "source.add",
    description:
      "Add a logical data source. Credentials never go here: connectionRef names a host-resolved connection.",
    payload: SourceSchema.extend({ id: IdSchema }),
    apply(draft, { id, ...source }) {
      requireAbsent(draft.sources, id, "Source", "sources");
      draft.sources[id] = source;
      return { id };
    },
  }),
  "source.update": defineCommand({
    type: "source.update",
    description: "Change a source (merge patch).",
    payload: z.strictObject({ id: IdSchema, changes: patchOf(SourceSchema) }),
    apply(draft, { id, changes }) {
      draft.sources[id] = mergePatch(
        requireEntry(draft.sources, id, "Source", "sources"),
        changes,
      ) as DashboardDocument["sources"][string];
    },
  }),
  "source.remove": defineCommand({
    type: "source.remove",
    description: "Remove a source. Fails while datasets use it.",
    payload: z.strictObject({ id: IdSchema }),
    apply(draft, { id }) {
      requireEntry(draft.sources, id, "Source", "sources");
      const users = Object.entries(draft.datasets)
        .filter(([, d]) => d.source === id)
        .map(([k]) => k);
      if (users.length > 0)
        fail(
          "REFERENCE_IN_USE",
          `Source "${id}" is used by datasets: ${users.join(", ")}.`,
          pointer("sources", id),
          { referencedBy: users },
        );
      delete draft.sources[id];
    },
  }),

  "dataset.add": defineCommand({
    type: "dataset.add",
    description: "Add a dataset: a query against a source plus optional transforms.",
    payload: DatasetSchema.extend({ id: IdSchema }),
    apply(draft, { id, ...dataset }) {
      requireAbsent(draft.datasets, id, "Dataset", "datasets");
      draft.datasets[id] = dataset;
      return { id };
    },
  }),
  "dataset.update": defineCommand({
    type: "dataset.update",
    description: "Change a dataset (merge patch; arrays such as transforms are replaced whole).",
    payload: z.strictObject({ id: IdSchema, changes: patchOf(DatasetSchema) }),
    apply(draft, { id, changes }) {
      draft.datasets[id] = mergePatch(
        requireEntry(draft.datasets, id, "Dataset", "datasets"),
        changes,
      ) as DashboardDocument["datasets"][string];
    },
  }),
  "dataset.remove": defineCommand({
    type: "dataset.remove",
    description: "Remove a dataset. Fails while widgets use it or other datasets join it.",
    payload: z.strictObject({ id: IdSchema }),
    apply(draft, { id }) {
      requireEntry(draft.datasets, id, "Dataset", "datasets");
      const users = Object.entries(draft.widgets)
        .filter(([, w]) => w.dataset === id)
        .map(([k]) => k);
      const joinedBy = Object.entries(draft.datasets)
        .filter(([, d]) => d.transforms?.some((t) => t.type === "join" && t.dataset === id))
        .map(([k]) => k);
      if (users.length > 0 || joinedBy.length > 0)
        fail(
          "REFERENCE_IN_USE",
          `Dataset "${id}" is used by ${[
            ...(users.length ? [`widgets: ${users.join(", ")}`] : []),
            ...(joinedBy.length ? [`datasets joining it: ${joinedBy.join(", ")}`] : []),
          ].join("; ")}.`,
          pointer("datasets", id),
          { referencedBy: users, joinedBy },
        );
      delete draft.datasets[id];
    },
  }),

  "widget.add": defineCommand({
    type: "widget.add",
    description:
      "Add a widget and place it. Without id one is generated; without position it goes below existing widgets at the type's default size.",
    payload: WidgetSchema.extend({
      id: IdSchema.optional(),
      position: Position.optional(),
      /** Page to place it on; default the first page. */
      page: IdSchema.optional(),
    }),
    apply(draft, { id: requestedId, position, page, ...widget }, ctx) {
      const id = requestedId ?? ctx.newId(widget.type, Object.keys(draft.widgets));
      requireAbsent(draft.widgets, id, "Widget", "widgets");
      draft.widgets[id] = widget;
      const size = ctx.widgets.get(widget.type)?.defaultSize ?? { w: 4, h: 3 };
      const w = position?.w ?? Math.min(size.w, draft.layout.columns);
      draft.layout.items.push({
        widgetId: id,
        x: position?.x ?? 0,
        y: position?.y ?? bottom(draft, page ?? draft.pages?.[0]?.id),
        w,
        h: position?.h ?? size.h,
        ...(page ? { page } : {}),
      });
      return { id };
    },
  }),
  "widget.update": defineCommand({
    type: "widget.update",
    description: "Change a widget (merge patch: encoding/options merge per key, null removes).",
    payload: z.strictObject({ id: IdSchema, changes: patchOf(WidgetSchema) }),
    apply(draft, { id, changes }) {
      draft.widgets[id] = mergePatch(
        requireEntry(draft.widgets, id, "Widget", "widgets"),
        changes,
      ) as DashboardDocument["widgets"][string];
    },
  }),
  "widget.remove": defineCommand({
    type: "widget.remove",
    description: "Remove a widget and its layout item.",
    payload: z.strictObject({ id: IdSchema }),
    apply(draft, { id }) {
      requireEntry(draft.widgets, id, "Widget", "widgets");
      delete draft.widgets[id];
      draft.layout.items = draft.layout.items.filter((i) => i.widgetId !== id);
    },
  }),
  "widget.duplicate": defineCommand({
    type: "widget.duplicate",
    description: "Copy a widget; the copy is placed below existing widgets.",
    payload: z.strictObject({ id: IdSchema, newId: IdSchema.optional() }),
    apply(draft, { id, newId }, ctx) {
      const source = requireEntry(draft.widgets, id, "Widget", "widgets");
      const item = layoutItem(draft, id);
      const copyId = newId ?? ctx.newId(`${id}-copy`, Object.keys(draft.widgets));
      requireAbsent(draft.widgets, copyId, "Widget", "widgets");
      draft.widgets[copyId] = structuredClone(source);
      draft.layout.items.push({
        widgetId: copyId,
        x: item.x,
        y: bottom(draft, pageOf(draft, item)),
        w: item.w,
        h: item.h,
        ...(item.page ? { page: item.page } : {}),
      });
      return { id: copyId };
    },
  }),
  "widget.changeType": defineCommand({
    type: "widget.changeType",
    description:
      "Switch a widget to another visual type, keeping its dataset, title, style and every field binding the new type can use (x/category and y/value map onto each other). Options reset.",
    payload: z.strictObject({ id: IdSchema, type: z.string().min(1).max(100) }),
    apply(draft, { id, type }, ctx) {
      const widget = requireEntry(draft.widgets, id, "Widget", "widgets");
      const def = ctx.widgets.get(type);
      if (!def)
        fail("UNKNOWN_WIDGET_TYPE", `Widget type "${type}" is not registered.`, "/payload/type", {
          availableTypes: [...ctx.widgets.keys()],
        });
      const old = widget.encoding ?? {};
      const equivalents: Record<string, string[]> = {
        x: ["category"],
        category: ["x"],
        y: ["value"],
        value: ["y"],
      };
      const encoding: NonNullable<typeof widget.encoding> = {};
      for (const channel of Object.keys(def.channels)) {
        const from = [channel, ...(equivalents[channel] ?? [])].find((c) => old[c]);
        const binding = from ? old[from] : undefined;
        if (!binding) continue;
        const { timeUnit, aggregate, ...rest } = binding;
        const spec = def.channels[channel];
        encoding[channel] = {
          ...rest,
          ...(timeUnit && spec?.timeUnit ? { timeUnit } : {}),
          ...(aggregate && spec?.aggregate ? { aggregate } : {}),
        };
      }
      widget.type = type;
      widget.encoding = encoding;
      delete widget.options;
      if (!def.requiresDataset) delete widget.dataset;
    },
  }),
  "widget.setEncoding": defineCommand({
    type: "widget.setEncoding",
    description: "Bind one encoding channel to a field, or clear it with null.",
    payload: z.strictObject({
      id: IdSchema,
      channel: z.string().min(1),
      value: EncodingChannelSchema.nullable(),
    }),
    apply(draft, { id, channel, value }) {
      const widget = requireEntry(draft.widgets, id, "Widget", "widgets");
      const encoding = { ...widget.encoding };
      if (value === null) delete encoding[channel];
      else encoding[channel] = value;
      widget.encoding = encoding;
    },
  }),

  "layout.move": defineCommand({
    type: "layout.move",
    description:
      "Move a widget to grid cell (x, y), optionally onto another page. Fails on overlap or out of bounds once the command/transaction completes.",
    payload: z.strictObject({
      widgetId: IdSchema,
      x: z.int().min(0),
      y: z.int().min(0),
      page: IdSchema.optional(),
      collision: Collision,
    }),
    apply(draft, { widgetId, x, y, page, collision }) {
      const item = layoutItem(draft, widgetId);
      Object.assign(item, { x, y }, page ? { page } : {});
      if (collision === "push") pushOverlaps(itemsOn(draft, pageOf(draft, item)), widgetId);
    },
  }),
  "layout.resize": defineCommand({
    type: "layout.resize",
    description: "Resize a widget to w columns × h rows.",
    payload: z.strictObject({
      widgetId: IdSchema,
      w: z.int().min(1),
      h: z.int().min(1),
      collision: Collision,
    }),
    apply(draft, { widgetId, w, h, collision }) {
      const item = Object.assign(layoutItem(draft, widgetId), { w, h });
      if (collision === "push") pushOverlaps(itemsOn(draft, pageOf(draft, item)), widgetId);
    },
  }),
  "layout.update": defineCommand({
    type: "layout.update",
    description: "Change grid settings (columns, rowHeight).",
    payload: z.strictObject({
      columns: z.int().min(1).optional(),
      rowHeight: z.int().min(1).optional(),
    }),
    apply(draft, changes) {
      if (changes.columns !== undefined) draft.layout.columns = changes.columns;
      if (changes.rowHeight !== undefined) draft.layout.rowHeight = changes.rowHeight;
    },
  }),

  "page.add": defineCommand({
    type: "page.add",
    description:
      "Add a report page (tab). The first page added takes every existing widget. position: index in the tab order (default last).",
    payload: z.strictObject({
      id: IdSchema.optional(),
      title: PageSchema.shape.title,
      position: z.int().min(0).optional(),
    }),
    apply(draft, { id: requestedId, title, position }, ctx) {
      const pages = draft.pages ?? [];
      const id =
        requestedId ??
        ctx.newId(
          "page",
          pages.map((p) => p.id),
        );
      if (pages.some((p) => p.id === id))
        fail("ALREADY_EXISTS", `Page "${id}" already exists.`, "/payload/id");
      if (pages.length === 0) for (const item of draft.layout.items) item.page = id;
      else pinPages(draft);
      pages.splice(Math.min(position ?? pages.length, pages.length), 0, { id, title });
      draft.pages = pages;
      return { id };
    },
  }),
  "page.update": defineCommand({
    type: "page.update",
    description: "Rename a page.",
    payload: z.strictObject({ id: IdSchema, title: PageSchema.shape.title }),
    apply(draft, { id, title }) {
      const page = draft.pages?.[pageIndex(draft, id)];
      if (page) page.title = title;
    },
  }),
  "page.move": defineCommand({
    type: "page.move",
    description: "Move a page to another position in the tab order.",
    payload: z.strictObject({ id: IdSchema, position: z.int().min(0) }),
    apply(draft, { id, position }) {
      pinPages(draft);
      const pages = draft.pages ?? [];
      const [page] = pages.splice(pageIndex(draft, id), 1);
      if (page) pages.splice(Math.min(position, pages.length), 0, page);
    },
  }),
  "page.remove": defineCommand({
    type: "page.remove",
    description: "Remove an empty page. Fails while widgets are on it: move or remove them first.",
    payload: z.strictObject({ id: IdSchema }),
    apply(draft, { id }) {
      const index = pageIndex(draft, id);
      const widgets = itemsOn(draft, id).map((i) => i.widgetId);
      if (widgets.length > 0)
        fail(
          "PAGE_NOT_EMPTY",
          `Page "${id}" still has widgets: ${widgets.join(", ")}.`,
          pointer("pages", index),
          {
            widgets,
          },
        );
      pinPages(draft);
      draft.pages?.splice(index, 1);
      if (draft.pages?.length === 0) delete draft.pages;
    },
  }),

  "variable.add": defineCommand({
    type: "variable.add",
    description:
      'Add a report variable (what slicers and chart clicks set). Datasets use it as { "$var": id } in their query or filter values.',
    payload: VariableSchema.extend({ id: IdSchema }),
    apply(draft, { id, ...variable }) {
      draft.variables ??= {};
      const variables = draft.variables;
      requireAbsent(variables, id, "Variable", "variables");
      variables[id] = variable;
      return { id };
    },
  }),
  "variable.update": defineCommand({
    type: "variable.update",
    description: "Change a variable's definition (merge patch).",
    payload: z.strictObject({ id: IdSchema, changes: patchOf(VariableSchema) }),
    apply(draft, { id, changes }) {
      draft.variables ??= {};
      const variables = draft.variables;
      variables[id] = mergePatch(
        requireEntry(variables, id, "Variable", "variables"),
        changes,
      ) as NonNullable<DashboardDocument["variables"]>[string];
    },
  }),
  "variable.remove": defineCommand({
    type: "variable.remove",
    description:
      "Remove a variable. Fails (UNKNOWN_VARIABLE) while datasets or widgets still use it.",
    payload: z.strictObject({ id: IdSchema }),
    apply(draft, { id }) {
      const variables = draft.variables ?? {};
      requireEntry(variables, id, "Variable", "variables");
      delete variables[id];
      if (Object.keys(variables).length === 0) delete draft.variables;
    },
  }),

  "theme.update": defineCommand({
    type: "theme.update",
    description:
      "Change the report theme (merge patch: mode, palette, fonts, colours; null resets a value).",
    payload: patchOf(ThemeSchema),
    apply(draft, patch) {
      draft.theme = mergePatch(
        draft.theme ?? { mode: "light" },
        patch,
      ) as DashboardDocument["theme"];
    },
  }),
};

type Builtins = typeof builtinCommands;

/** Typed union of built-in commands, for autocomplete in the SDK. */
export type BuiltinCommand = {
  [K in keyof Builtins]: { type: K; payload: z.input<Builtins[K]["payload"]> };
}[keyof Builtins];

/** Any command, including ones from extensions. Serializable. */
export interface Command {
  type: string;
  payload?: unknown;
}

/**
 * Every command's type, description and payload as JSON Schema: what an agent needs to write
 * valid commands without reading source code. A merge patch names the schema of what it changes in
 * `mergePatchOf`: any key may be left out, or null to remove it. It is a schema of its own (its
 * `$ref`s start there) and an annotation, which strict validators need to be told of.
 */
export function describeCommands(
  commands: Iterable<CommandDefinition>,
): { type: string; description: string; payload: Record<string, unknown> }[] {
  return [...commands].map((def) => ({
    type: def.type,
    description: def.description,
    payload: z.toJSONSchema(def.payload, {
      io: "input",
      unrepresentable: "any",
      override: ({ zodSchema, jsonSchema }) => {
        const target = patchTargets.get(zodSchema);
        if (target) jsonSchema.mergePatchOf = z.toJSONSchema(target, { io: "input" });
      },
    }) as Record<string, unknown>,
  }));
}
