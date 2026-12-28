import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type Command,
  createDashboard,
  dashboardJsonSchema,
  describeWidget,
  kpiWidget,
  openDashboard,
  parseDashboard,
  validateWidgetFields,
} from "./index.js";

function seeded() {
  const dash = createDashboard({ id: "sales", title: "Sales" });
  const res = dash.transaction([
    { type: "source.add", payload: { id: "local", adapter: "json", connectionRef: "sales-file" } },
    { type: "dataset.add", payload: { id: "monthly", source: "local", query: { path: "rows" } } },
    {
      type: "widget.add",
      payload: {
        id: "revenue",
        type: "line-chart",
        dataset: "monthly",
        encoding: { x: { field: "month" }, y: { field: "revenue" } },
      },
    },
  ]);
  expect(res.ok).toBe(true);
  return dash;
}

describe("createDashboard", () => {
  it("creates a valid empty document with defaults", () => {
    const doc = createDashboard({ title: "My Dashboard" }).toJSON();
    expect(doc).toMatchObject({
      schemaVersion: 1,
      metadata: { title: "My Dashboard" },
      widgets: {},
      layout: { type: "grid", columns: 12, items: [] },
    });
    expect(parseDashboard(JSON.stringify(doc)).ok).toBe(true);
  });

  it("freezes documents so consumers cannot bypass commands", () => {
    const doc = seeded().document;
    expect(Object.isFrozen(doc.widgets.revenue)).toBe(true);
  });
});

describe("commands", () => {
  it("adds a widget with default size below existing widgets", () => {
    const dash = seeded();
    const res = dash.execute({
      type: "widget.add",
      payload: { type: "kpi", dataset: "monthly", encoding: { value: { field: "revenue" } } },
    });
    expect(res.ok && res.results).toEqual([{ id: "kpi-1" }]);
    expect(dash.document.layout.items.at(-1)).toEqual({
      widgetId: "kpi-1",
      x: 0,
      y: 4,
      w: 3,
      h: 2,
    });
  });

  it("moves and resizes", () => {
    const dash = seeded();
    expect(
      dash.execute({ type: "layout.move", payload: { widgetId: "revenue", x: 2, y: 1 } }).ok,
    ).toBe(true);
    expect(
      dash.execute({ type: "layout.resize", payload: { widgetId: "revenue", w: 10, h: 3 } }).ok,
    ).toBe(true);
    expect(dash.document.layout.items[0]).toEqual({ widgetId: "revenue", x: 2, y: 1, w: 10, h: 3 });
  });

  it("rejects out-of-bounds and overlapping layout with structured errors", () => {
    const dash = seeded();
    const oob = dash.execute({
      type: "layout.resize",
      payload: { widgetId: "revenue", w: 13, h: 3 },
    });
    expect(!oob.ok && oob.errors[0]?.code).toBe("LAYOUT_OUT_OF_BOUNDS");
    dash.execute({
      type: "widget.add",
      payload: { id: "note", type: "text", options: { content: "hi" } },
    });
    const overlap = dash.execute({
      type: "layout.move",
      payload: { widgetId: "note", x: 0, y: 0 },
    });
    expect(!overlap.ok && overlap.errors[0]).toMatchObject({
      code: "LAYOUT_OVERLAP",
      details: { overlapsWith: "revenue" },
    });
  });

  it("updates with merge-patch semantics", () => {
    const dash = seeded();
    dash.execute({
      type: "widget.update",
      payload: {
        id: "revenue",
        changes: { options: { line: { smooth: true } }, title: "Revenue" },
      },
    });
    dash.execute({ type: "widget.update", payload: { id: "revenue", changes: { title: null } } });
    expect(dash.document.widgets.revenue).toMatchObject({
      options: { line: { smooth: true } },
      encoding: { x: { field: "month" } },
    });
    expect(dash.document.widgets.revenue?.title).toBeUndefined();
  });

  it("reports unknown commands, bad payloads and missing targets", () => {
    const dash = seeded();
    const unknown = dash.execute({ type: "widget.explode", payload: {} });
    expect(!unknown.ok && unknown.errors[0]?.code).toBe("UNKNOWN_COMMAND");
    const bad = dash.execute({
      type: "layout.move",
      payload: { widgetId: "revenue", x: -1, y: 0 },
    });
    expect(!bad.ok && bad.errors[0]).toMatchObject({ code: "INVALID_PAYLOAD", path: "/payload/x" });
    const missing = dash.execute({ type: "widget.remove", payload: { id: "nope" } });
    expect(!missing.ok && missing.errors[0]?.code).toBe("NOT_FOUND");
  });

  it("validates widget config against its definition", () => {
    const dash = seeded();
    const res = dash.execute({
      type: "widget.update",
      payload: {
        id: "revenue",
        changes: { options: { line: { smooth: "yes" } }, encoding: { y: null } },
      },
    });
    expect(!res.ok && res.errors.map((e) => e.code)).toEqual(["INVALID_OPTION"]);
    // Incomplete visuals are valid (editors bind fields after adding), with a warning.
    const incomplete = dash.execute({
      type: "widget.update",
      payload: { id: "revenue", changes: { encoding: { y: null } } },
    });
    expect(incomplete.ok && incomplete.warnings.map((w) => w.code)).toEqual(["MISSING_CHANNEL"]);
  });

  it("refuses to remove referenced datasets and sources", () => {
    const dash = seeded();
    const res = dash.execute({ type: "dataset.remove", payload: { id: "monthly" } });
    expect(!res.ok && res.errors[0]).toMatchObject({
      code: "REFERENCE_IN_USE",
      details: { referencedBy: ["revenue"] },
    });
  });

  it("duplicates widgets with deterministic ids", () => {
    const dash = seeded();
    const res = dash.execute({ type: "widget.duplicate", payload: { id: "revenue" } });
    expect(res.ok && res.results).toEqual([{ id: "revenue-copy-1" }]);
    expect(dash.document.layout.items.at(-1)).toMatchObject({ widgetId: "revenue-copy-1", y: 4 });
  });

  it("enforces expectedRevision", () => {
    const dash = seeded();
    const res = dash.execute(
      { type: "theme.update", payload: { mode: "dark" } },
      { expectedRevision: 0 },
    );
    expect(!res.ok && res.errors[0]?.code).toBe("REVISION_CONFLICT");
  });

  it("dry-runs without committing", () => {
    const dash = seeded();
    const before = dash.document;
    const res = dash.execute({ type: "theme.update", payload: { mode: "dark" } }, { dryRun: true });
    expect(res.ok && res.document.theme).toEqual({ mode: "dark" });
    expect(dash.document).toBe(before);
  });
});

describe("formatting and editor commands", () => {
  it("pushes overlapped widgets down instead of failing when asked", () => {
    const dash = seeded();
    dash.execute({
      type: "widget.add",
      payload: { id: "note", type: "text", options: { content: "x" } },
    });
    const res = dash.execute({
      type: "layout.move",
      payload: { widgetId: "note", x: 0, y: 0, collision: "push" },
    });
    expect(res.ok).toBe(true);
    expect(dash.document.layout.items).toEqual([
      { widgetId: "revenue", x: 0, y: 2, w: 6, h: 4 },
      { widgetId: "note", x: 0, y: 0, w: 4, h: 2 },
    ]);
  });

  it("switches visual type keeping compatible field bindings", () => {
    const dash = seeded();
    dash.execute({
      type: "widget.update",
      payload: {
        id: "revenue",
        changes: { options: { line: { smooth: true } }, style: { background: "#ffffff" } },
      },
    });
    expect(
      dash.execute({ type: "widget.changeType", payload: { id: "revenue", type: "pie-chart" } }).ok,
    ).toBe(true);
    expect(dash.document.widgets.revenue).toEqual({
      type: "pie-chart",
      dataset: "monthly",
      encoding: { category: { field: "month" }, value: { field: "revenue" } },
      style: { background: "#ffffff" },
    });
  });

  it("validates formatting values, rejecting non-hex colours", () => {
    const dash = seeded();
    const css = dash.execute({
      type: "widget.update",
      payload: {
        id: "revenue",
        changes: { style: { background: "url(https://evil.example/x.png)" } },
      },
    });
    expect(!css.ok && css.errors[0]?.path).toBe("/widgets/revenue/style/background");
    const ok = dash.execute({
      type: "widget.update",
      payload: {
        id: "revenue",
        changes: {
          options: {
            legend: { position: "bottom" },
            yAxis: { min: 0, format: { style: "compact" } },
            seriesColors: { North: "#ff0000" },
          },
        },
      },
    });
    expect(ok.ok).toBe(true);
  });

  it("patches the theme", () => {
    const dash = seeded();
    dash.execute({ type: "theme.update", payload: { palette: ["#111111", "#222222"] } });
    dash.execute({ type: "theme.update", payload: { mode: "dark" } });
    expect(dash.document.theme).toEqual({ mode: "dark", palette: ["#111111", "#222222"] });
  });

  it("exposes format-pane metadata in JSON Schema", () => {
    const schema = describeWidget(kpiWidget) as {
      options: {
        properties: Record<
          string,
          { title?: string; properties?: Record<string, { control?: string }> }
        >;
      };
    };
    expect(schema.options.properties.value?.title).toBe("Callout value");
    expect(schema.options.properties.value?.properties?.color?.control).toBe("color");
  });
});

describe("transactions", () => {
  it("are atomic: a failing command leaves the document untouched", () => {
    const dash = seeded();
    const before = dash.document;
    const res = dash.transaction([
      { type: "widget.add", payload: { id: "a", type: "text", options: { content: "x" } } },
      { type: "widget.remove", payload: { id: "missing" } },
    ]);
    expect(!res.ok && res.errors[0]?.details).toMatchObject({ commandIndex: 1 });
    expect(dash.document).toBe(before);
  });

  it("validate references only at the end, so order within a transaction is free", () => {
    const dash = createDashboard();
    const res = dash.transaction([
      { type: "widget.add", payload: { id: "t", type: "table", dataset: "d" } },
      { type: "dataset.add", payload: { id: "d", source: "s" } },
      { type: "source.add", payload: { id: "s", adapter: "memory" } },
    ]);
    expect(res.ok).toBe(true);
  });

  it("form one undo step", () => {
    const dash = createDashboard();
    dash.transaction([
      { type: "widget.add", payload: { id: "a", type: "text", options: { content: "a" } } },
      { type: "widget.add", payload: { id: "b", type: "text", options: { content: "b" } } },
    ]);
    dash.undo();
    expect(dash.document.widgets).toEqual({});
  });
});

describe("history", () => {
  it("undoes and redoes, notifying subscribers", () => {
    const dash = seeded();
    const events: string[] = [];
    dash.subscribe((e) => events.push(e.origin));
    const before = dash.document;
    dash.execute({ type: "theme.update", payload: { mode: "dark" } });
    const after = dash.document;
    expect(dash.undo()).toBe(true);
    expect(dash.document).toBe(before);
    expect(dash.redo()).toBe(true);
    expect(dash.document).toBe(after);
    expect(events).toEqual(["execute", "undo", "redo"]);
  });

  it("undo is a no-op on a fresh dashboard", () => {
    expect(createDashboard().undo()).toBe(false);
  });
});

describe("parseDashboard", () => {
  it("rejects invalid JSON, future versions, unknown keys and broken references", () => {
    expect(parseDashboard("{").ok).toBe(false);
    const future = parseDashboard({ schemaVersion: 99, id: "x", metadata: { title: "x" } });
    expect(!future.ok && future.errors[0]?.code).toBe("UNSUPPORTED_SCHEMA_VERSION");
    const typo = parseDashboard({ schemaVersion: 1, id: "x", metadata: { titel: "x" } });
    expect(typo.ok).toBe(false);
    const dangling = parseDashboard({
      schemaVersion: 1,
      id: "x",
      metadata: { title: "x" },
      datasets: { d: { source: "nope" } },
    });
    expect(!dangling.ok && dangling.errors[0]).toMatchObject({
      code: "UNKNOWN_SOURCE",
      path: "/datasets/d/source",
    });
  });

  it("keeps unknown widget types with a warning (portability)", () => {
    const res = openDashboard({
      schemaVersion: 1,
      id: "x",
      metadata: { title: "x" },
      widgets: { w: { type: "acme-gauge", options: { needle: 3 } } },
      layout: { type: "grid", items: [{ widgetId: "w", x: 0, y: 0, w: 2, h: 2 }] },
    });
    expect(res.ok && res.warnings[0]?.code).toBe("UNKNOWN_WIDGET_TYPE");
    expect(res.ok && res.value.document.widgets.w?.options).toEqual({ needle: 3 });
  });

  it("round-trips through JSON without loss", () => {
    const doc = seeded().toJSON();
    const res = parseDashboard(JSON.stringify(doc));
    expect(res.ok && res.value).toEqual(doc);
  });
});

describe("agent-facing metadata", () => {
  it("exposes JSON Schema for documents and widget options", () => {
    expect(dashboardJsonSchema()).toMatchObject({
      type: "object",
      required: expect.arrayContaining(["schemaVersion", "id", "metadata"]),
    });
    expect(describeWidget(kpiWidget)).toMatchObject({ type: "kpi", options: { type: "object" } });
  });

  it("reports missing fields with available alternatives", () => {
    const widget = seeded().document.widgets.revenue;
    if (!widget) throw new Error("missing");
    expect(validateWidgetFields("revenue", widget, ["month", "sales"])).toEqual([
      expect.objectContaining({
        code: "INVALID_FIELD_REFERENCE",
        path: "/widgets/revenue/encoding/y/field",
        details: { availableFields: ["month", "sales"] },
      }),
    ]);
  });
});

describe("invariants (property-based)", () => {
  const ids = fc.constantFrom("a", "b", "c", "revenue");
  const command: fc.Arbitrary<Command> = fc.oneof(
    fc.record({
      type: fc.constant("widget.add"),
      payload: fc.record({
        id: ids,
        type: fc.constant("text"),
        options: fc.constant({ content: "x" }),
      }),
    }),
    fc.record({ type: fc.constant("widget.remove"), payload: fc.record({ id: ids }) }),
    fc.record({ type: fc.constant("widget.duplicate"), payload: fc.record({ id: ids }) }),
    fc.record({
      type: fc.constant("layout.move"),
      payload: fc.record({ widgetId: ids, x: fc.nat(14), y: fc.nat(10) }),
    }),
    fc.record({
      type: fc.constant("layout.resize"),
      payload: fc.record({
        widgetId: ids,
        w: fc.integer({ min: 1, max: 14 }),
        h: fc.integer({ min: 1, max: 5 }),
      }),
    }),
  );

  it("every committed document is valid, failures change nothing, undo-all restores the start", () => {
    fc.assert(
      fc.property(fc.array(command, { maxLength: 30 }), (cmds) => {
        const dash = seeded();
        const start = dash.document;
        let commits = 0;
        for (const cmd of cmds) {
          const before = dash.document;
          const res = dash.execute(cmd);
          if (res.ok) {
            commits++;
            expect(parseDashboard(res.document).ok).toBe(true);
          } else {
            expect(dash.document).toBe(before);
          }
        }
        for (let i = 0; i < commits; i++) expect(dash.undo()).toBe(true);
        expect(dash.document).toBe(start);
      }),
    );
  });

  it("replaying the same commands gives the same document (determinism)", () => {
    fc.assert(
      fc.property(fc.array(command, { maxLength: 20 }), (cmds) => {
        const a = seeded();
        const b = seeded();
        for (const cmd of cmds) {
          a.execute(cmd);
          b.execute(cmd);
        }
        expect(a.toJSON()).toEqual(b.toJSON());
      }),
    );
  });
});
