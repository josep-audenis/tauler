import type { DashboardDocument } from "@tauler/core";

/**
 * What differs between two documents, entry by entry: the new value, or null for what is gone.
 * `layout` is by widget id, so widgets that were pushed aside or placed automatically show.
 */
export function changedEntries(
  before: DashboardDocument,
  after: DashboardDocument,
): Record<string, unknown> {
  const changed: Record<string, unknown> = {};
  const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  const places = (doc: DashboardDocument) =>
    Object.fromEntries(doc.layout.items.map(({ widgetId, ...place }) => [widgetId, place]));
  const grid = ({ layout: { columns, rowHeight } }: DashboardDocument) => ({ columns, rowHeight });
  const records: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ["sources", before.sources, after.sources],
    ["datasets", before.datasets, after.datasets],
    ["variables", before.variables ?? {}, after.variables ?? {}],
    ["widgets", before.widgets, after.widgets],
    ["layout", places(before), places(after)],
  ];
  for (const [section, a, b] of records) {
    const entries = [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .filter((id) => differs(a[id], b[id]))
      .map((id) => [id, b[id] ?? null] as const);
    if (entries.length > 0) changed[section] = Object.fromEntries(entries);
  }
  const whole: [string, unknown, unknown][] = [
    ["id", before.id, after.id],
    ["metadata", before.metadata, after.metadata],
    ["pages", before.pages, after.pages],
    ["grid", grid(before), grid(after)],
    ["theme", before.theme, after.theme],
  ];
  for (const [section, a, b] of whole) if (differs(a, b)) changed[section] = b ?? null;
  return changed;
}
