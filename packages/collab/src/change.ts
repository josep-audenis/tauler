import {
  type Command,
  type CommandResult,
  type Dashboard,
  type DashboardDocument,
  type DashboardOptions,
  type LayoutItem,
  LayoutItemSchema,
  openDashboard,
  type Page,
  pageOf,
  pushOverlaps,
} from "@tauler/core";
import { z } from "zod";

/** One entry of the document set to `value` (absent: removed), if it still is `was` (absent: not there). */
export interface Edit {
  path: string[];
  was?: unknown;
  value?: unknown;
}

/**
 * One change on the wire: a transaction, an undo or redo (`edits`), or a whole document put in
 * place of the current one.
 */
export type Change =
  { commands: Command[] } | { edits: Edit[] } | { document: Record<string, unknown> };

export const ChangeSchema = z.union([
  z.strictObject({
    commands: z
      .array(z.strictObject({ type: z.string(), payload: z.unknown().optional() }))
      .min(1)
      .max(1000),
  }),
  z.strictObject({
    edits: z
      .array(
        z.strictObject({
          path: z
            .array(z.string().refine((key) => key !== "__proto__"))
            .min(1)
            .max(100),
          was: z.unknown().optional(),
          value: z.unknown().optional(),
        }),
      )
      .min(1),
  }),
  z.strictObject({ document: z.record(z.string(), z.unknown()) }),
]);

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether two JSON values are the same, whatever the order of their keys. */
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, i) => equal(value, b[i]));
  if (!isFields(a) || !isFields(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && equal(a[key], b[key]))
  );
}

/** The document with its lists as maps by id, so edits of two widgets or two pages never meet. */
function toMaps({ layout, pages = [], ...rest }: DashboardDocument): Fields {
  const { items, ...grid } = layout;
  return {
    ...rest,
    layout: grid,
    places: Object.fromEntries(items.map((item) => [item.widgetId, item])),
    pages: Object.fromEntries(pages.map((page) => [page.id, page])),
    pageOrder: pages.map((page) => page.id),
  };
}

function fromMaps(maps: Fields): DashboardDocument {
  const { layout, places, pages, pageOrder, ...rest } = maps as Fields & {
    layout: object;
    places: Record<string, LayoutItem>;
    pages: Record<string, Page>;
    pageOrder: string[];
  };
  const order = new Set([
    ...pageOrder.filter((id) => Object.hasOwn(pages, id)),
    ...Object.keys(pages),
  ]);
  return {
    ...rest,
    // Checked here because `applyEdits` moves them before the document is validated.
    layout: { ...layout, items: LayoutItemSchema.array().parse(Object.values(places)) },
    ...(order.size > 0 ? { pages: [...order].map((id) => pages[id]) } : {}),
  } as DashboardDocument;
}

const entry = (parent: unknown, key: string): unknown =>
  isFields(parent) && Object.hasOwn(parent, key) ? parent[key] : undefined;

/**
 * What takes a document from `from` to `to`, entry by entry, leaving out the entries that are no
 * longer in `current` as `from` has them: someone else has changed those since. A widget's place
 * is one entry.
 */
export function editsBetween(
  from: DashboardDocument,
  to: DashboardDocument,
  current: DashboardDocument,
): Edit[] {
  const edits: Edit[] = [];
  const walk = (a: Fields, b: Fields, now: unknown, path: string[]) => {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const was = entry(a, key);
      const value = entry(b, key);
      if (equal(was, value)) continue;
      const at = [...path, key];
      if (isFields(was) && isFields(value) && path[0] !== "places")
        walk(was, value, entry(now, key), at);
      else if (equal(entry(now, key), was))
        edits.push({
          path: at,
          ...(was === undefined ? {} : { was }),
          ...(value === undefined ? {} : { value }),
        });
    }
  };
  walk(toMaps(from), toMaps(to), toMaps(current), []);
  return edits;
}

/** The document after `edits`, not validated. Widgets in the way of one put back move down. */
function applyEdits(document: DashboardDocument, edits: Edit[]): DashboardDocument {
  const maps = toMaps(structuredClone(document));
  const placed: string[] = [];
  for (const { path, was, value } of edits) {
    const key = path.at(-1) as string;
    const parent = path.slice(0, -1).reduce<unknown>(entry, maps);
    if (!isFields(parent) || !equal(entry(parent, key), was)) continue;
    if (value === undefined) delete parent[key];
    else parent[key] = structuredClone(value);
    if (path[0] === "places" && value !== undefined) placed.push(key);
  }
  const next = fromMaps(maps);
  for (const id of placed) {
    const item = next.layout.items.find((i) => i.widgetId === id);
    if (!item) continue;
    const page = pageOf(next, item);
    pushOverlaps(
      next.layout.items.filter((i) => pageOf(next, i) === page),
      id,
    );
  }
  return next;
}

/** Make `change` on `dashboard`. Everyone who does so from the same document gets the same one. */
export function applyChange(dashboard: Dashboard, change: Change): CommandResult {
  if ("commands" in change) return dashboard.transaction(change.commands);
  if ("edits" in change) return dashboard.replace(applyEdits(dashboard.document, change.edits));
  return dashboard.replace(change.document);
}

/** The outcome of `change` on `document`. */
export function applyTo(
  document: DashboardDocument,
  change: Change,
  options: DashboardOptions,
): CommandResult {
  const opened = openDashboard(document, options);
  return opened.ok ? applyChange(opened.value, change) : opened;
}
