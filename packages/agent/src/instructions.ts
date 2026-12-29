/**
 * How to work with a session's tools, for a system prompt (MCP clients get it on connecting).
 * Names only tools that are offered. Under 2,000 characters: some clients cut longer ones.
 */
export function instructions(offered: ReadonlySet<string>, readOnly: boolean): string {
  const can = (name: string) => offered.has(name);
  const steps = [
    can("inspect_document") && "inspect_document: what there is.",
    can("describe_source") &&
      `For new data: ${can("list_connections") ? "list_connections, source.add, then " : ""}describe_source for tables, fields and a starter query for dataset.add.`,
    can("list_widget_types") &&
      can("list_commands") &&
      "list_widget_types and list_commands, once: every type, option and payload.",
    can("execute") &&
      (readOnly
        ? "execute with dryRun: true to validate commands: this session may not change anything."
        : "execute, with related commands together and ids you choose. An error means nothing changed: fix it and resend. The answer lists what changed: do not read again to check."),
    can("check_dashboard") &&
      "check_dashboard when done: it runs the data as a viewer would. Fix what it reports.",
    can("read_dashboard") &&
      "read_dashboard for the numbers each visual shows: to check them, or to answer a question.",
    can("view_dashboard") &&
      "view_dashboard for each page you changed: fix text that is cut off or overlaps, and visuals too small to read.",
  ].filter((step) => step !== false);
  return `These tools work on one Tauler dashboard: sources (named connections) feed datasets (a query plus transforms), which feed widgets (a type, with fields bound to its channels) on a grid, on pages if there are several. Changes are validated commands: atomic, saved at once, undoable.

${steps.map((step, i) => `${i + 1}. ${step}`).join("\n")}

- Widgets cannot overlap. Without a position one goes below the others; layout.move and layout.resize with collision "push" move the others down.
- Filters: add a variable, use {"$var":"id"} as a filter's value or in a query, and set it from a slicer (options.variable) or a click (interactions.click). Unset, it filters nothing.
- Shape data in the dataset (filter, aggregate, top, calculate, join, sort), not by adding sources.
- Title every widget, and retitle it when what it shows changes.
- No credentials or URLs in the document: a source names a connection.`;
}
