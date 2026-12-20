import {
  builtinCommands,
  builtinWidgets,
  createDashboard,
  type DashboardDocument,
  type TaulerIssue,
} from "@tauler/core";
import { createDataEngine, memoryAdapter } from "@tauler/data";
import { describe, expect, it } from "vitest";
import {
  type AgentSessionOptions,
  type AuditEntry,
  openAgentSession,
  parsePolicy,
} from "./index.js";

function sample() {
  const dash = createDashboard({ id: "sales", title: "Sales" });
  dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "dataset.add", payload: { id: "rows", source: "mem", query: { table: "sales" } } },
  ]);
  return dash;
}

const addKpi = {
  type: "widget.add",
  payload: { id: "total", type: "kpi", dataset: "rows", encoding: { value: { field: "revenue" } } },
};

function open(options: AgentSessionOptions = {}) {
  const audit: AuditEntry[] = [];
  const saved: DashboardDocument[] = [];
  const dashboard = sample();
  const session = openAgentSession(dashboard, {
    audit: (e) => audit.push(e),
    save: async (doc) => {
      saved.push(doc);
    },
    ...options,
  });
  const call = (name: string, args: unknown = {}) => {
    const tool = session.tools.find((t) => t.name === name);
    if (!tool) throw new Error(`no tool ${name}`);
    // JSON.parse-typed: the answers are JSON the tests pick apart.
    return tool.call(args) as Promise<{ ok: boolean; value: ReturnType<typeof JSON.parse> }>;
  };
  return { session, dashboard, audit, saved, call };
}

const engine = () =>
  createDataEngine({
    adapters: [memoryAdapter],
    connections: () => ({
      tables: {
        sales: [
          { region: "North", revenue: 1 },
          { region: "South", revenue: 2 },
        ],
        empty: [],
      },
    }),
  });

describe("agent session", () => {
  it("offers tools with JSON Schemas that reject unknown and invalid arguments", async () => {
    const { session, call } = open();
    expect(session.tools.map((t) => t.name)).toEqual([
      "inspect_document",
      "get_document",
      "list_widget_types",
      "list_commands",
      "execute",
      "replace_document",
      "undo",
      "redo",
    ]);
    const execute = session.tools.find((t) => t.name === "execute");
    expect(execute?.inputSchema).toMatchObject({
      type: "object",
      required: ["commands"],
      additionalProperties: false,
    });
    const extra = await call("inspect_document", { verbose: true });
    expect(extra.value.errors[0].code).toBe("INVALID_ARGUMENTS");
    const wrong = await call("execute", { commands: [] });
    expect(wrong.value.errors[0]).toMatchObject({ code: "INVALID_ARGUMENTS", path: "/commands" });
  });

  it("executes, saves and undoes; dry runs save nothing", async () => {
    const { call, saved, audit } = open();
    const dry = await call("execute", { commands: [addKpi], dryRun: true });
    expect(dry.value.changed.widgets.total.type).toBe("kpi");
    expect(saved).toHaveLength(0);
    expect((await call("execute", { commands: [addKpi], expectedRevision: 1 })).ok).toBe(true);
    expect(saved.at(-1)?.widgets.total?.type).toBe("kpi");
    expect((await call("undo")).value).toMatchObject({ ok: true });
    expect(saved.at(-1)?.widgets).toEqual({});
    expect(audit.map((e) => [e.tool, e.ok, e.dryRun ?? false])).toEqual([
      ["execute", true, true],
      ["execute", true, false],
      ["undo", true, false],
    ]);
  });

  it("applies a policy: hides tools, refuses command types (dry runs too) and their undo", async () => {
    const { session, dashboard, call, audit } = open({
      policy: { tools: { deny: ["redo"] }, commands: { allow: ["widget.*", "layout.*"] } },
    });
    expect(session.tools.map((t) => t.name)).not.toContain("redo");
    const listed = (await call("list_commands")).value as { type: string }[];
    expect(listed.every((c) => /^(widget|layout)\./.test(c.type))).toBe(true);

    const removeSource = { type: "source.remove", payload: { id: "mem" } };
    for (const dryRun of [true, false]) {
      const refused = await call("execute", { commands: [addKpi, removeSource], dryRun });
      expect(refused.value.errors).toMatchObject([
        { code: "COMMAND_NOT_ALLOWED", path: "/commands/1/type" },
      ]);
    }
    expect((await call("execute", { commands: [addKpi] })).ok).toBe(true);
    expect((await call("undo")).value).toMatchObject({ ok: true });

    // A replace (an outside edit the host took in) may contain anything: under a command policy
    // it cannot be undone through the session.
    dashboard.replace({ ...dashboard.document, sources: {}, datasets: {} });
    const undo = await call("undo");
    expect(undo.value.errors[0].code).toBe("COMMAND_NOT_ALLOWED");
    expect(dashboard.document.sources).toEqual({});
    expect(audit.filter((e) => !e.ok).map((e) => [e.tool, e.errors])).toEqual([
      ["execute", ["COMMAND_NOT_ALLOWED"]],
      ["execute", ["COMMAND_NOT_ALLOWED"]],
      ["undo", ["COMMAND_NOT_ALLOWED"]],
    ]);
  });

  it("is read-only on request but still allows dry runs", async () => {
    const { session, call } = open({ readOnly: true });
    expect((await call("execute", { commands: [addKpi] })).value.errors[0].code).toBe("READ_ONLY");
    expect((await call("execute", { commands: [addKpi], dryRun: true })).ok).toBe(true);
    expect((await call("undo")).value.errors[0].code).toBe("READ_ONLY");
    expect(session.prompts.map((p) => p.name)).toEqual(["review_dashboard"]);
  });

  it("runs calls one at a time, each after beforeCall", async () => {
    const order: string[] = [];
    let block: TaulerIssue[] = [];
    const { call } = open({
      beforeCall: async () => {
        order.push("before");
        return block;
      },
    });
    await Promise.all([
      call("inspect_document").then(() => order.push("a")),
      call("inspect_document").then(() => order.push("b")),
    ]);
    expect(order).toEqual(["before", "a", "before", "b"]);
    block = [{ code: "READ_ERROR", message: "gone", path: "", severity: "error" }];
    expect((await call("inspect_document")).value.errors[0].code).toBe("READ_ERROR");
  });

  it("writes prompts that name only offered tools", () => {
    const { session } = open();
    const build = session.prompts.find((p) => p.name === "build_dashboard");
    const text = build?.text({ goal: "Revenue by month" }) ?? "";
    expect(text).toContain("Revenue by month");
    expect(text).toContain("execute");
    expect(text).not.toContain("preview_dataset");
  });

  it("rejects policies naming unknown tools or command types", () => {
    expect(() => parsePolicy({ tools: { deny: ["exec"] } })).toThrow(/"exec" matches no tool/);
    expect(() => parsePolicy({ commands: { deny: ["sources.*"] } })).toThrow(
      /"sources\.\*" matches no command type/,
    );
    expect(() => parsePolicy({ readonly: true })).toThrow(/Invalid agent policy/);
    expect(parsePolicy({ commands: { deny: ["source.*", "*"] } })).toBeTruthy();
  });

  it("describes every widget type and command within what clients pass on to a model", async () => {
    const { session, call } = open();
    const widgets = (await call("list_widget_types")).value;
    expect(widgets.widgets).toHaveLength(builtinWidgets.size);
    const bar = widgets.widgets.find((w: { type: string }) => w.type === "bar-chart");
    expect(bar.channels["x*"]).toContain("nominal");
    expect(bar.options).toContain("yAxis?: Axis");
    expect(bar.clickable).toBe(true);
    expect(widgets.shared.Axis).toContain("format?: Format");
    const commands = (await call("list_commands")).value;
    expect(commands).toHaveLength(Object.keys(builtinCommands).length);
    const payloadOf = (type: string) =>
      commands.find((c: { type: string }) => c.type === type).payload as string;
    // A union in a list is bracketed, and a patch says what it patches.
    expect(payloadOf("dataset.add")).toContain('transforms?: ({type: "select"');
    expect(payloadOf("theme.update")).toContain("patch of {mode: ");

    // Claude Code drops tool answers over 25,000 tokens and cuts instructions at 2 KB.
    for (const answer of [widgets, commands])
      expect(JSON.stringify(answer).length).toBeLessThan(25_000);
    for (const [type] of builtinWidgets) {
      const detail = await call("list_widget_types", { types: [type] });
      expect(detail.value[0].options.type).toBe("object");
      expect(JSON.stringify(detail.value).length).toBeLessThan(10_000);
    }
    expect(session.instructions.length).toBeLessThan(2000);
    const unknown = await call("list_widget_types", { types: ["pie"] });
    expect(unknown.value.errors[0]).toMatchObject({ code: "UNKNOWN_WIDGET_TYPE", path: "/types" });
  });

  it("answers a change with what it changed, pushed widgets included", async () => {
    const { call } = open();
    await call("execute", { commands: [addKpi] });
    const pushed = await call("execute", {
      commands: [
        { type: "widget.add", payload: { id: "note", type: "text", options: { content: "Hi" } } },
        { type: "layout.move", payload: { widgetId: "note", x: 0, y: 0, collision: "push" } },
      ],
    });
    expect(pushed.value.changed).toMatchObject({
      widgets: { note: { type: "text" } },
      layout: { note: { y: 0 }, total: { y: 2 } },
    });
    expect(pushed.value.changed.widgets.total).toBeUndefined();
    expect((await call("undo")).value.changed).toMatchObject({ widgets: { note: null } });
  });

  it("replaces the whole document as one undoable change", async () => {
    const { call, saved } = open();
    const fresh = { schemaVersion: 1, id: "new", metadata: { title: "New" } };
    expect((await call("replace_document", { document: fresh, dryRun: true })).ok).toBe(true);
    expect(saved).toHaveLength(0);
    expect((await call("replace_document", { document: { id: "x" } })).ok).toBe(false);
    expect((await call("replace_document", { document: fresh })).ok).toBe(true);
    expect(saved.at(-1)?.sources).toEqual({});
    await call("undo");
    expect(saved.at(-1)?.id).toBe("sales");
  });

  it("does not offer a way around a policy written before the tool existed", () => {
    const names = (options: AgentSessionOptions) =>
      open({ provider: engine(), ...options }).session.tools.map((t) => t.name);
    expect(names({})).toEqual(expect.arrayContaining(["replace_document", "check_dashboard"]));
    expect(names({ policy: { commands: { allow: ["*"] } } })).not.toContain("replace_document");
    const denied = names({ policy: { tools: { deny: ["execute", "preview_dataset"] } } });
    expect(denied).not.toContain("replace_document");
    expect(denied).not.toContain("check_dashboard");
  });

  it("checks what a viewer would see: missing fields, wrong types, failing and empty data", async () => {
    const { call } = open({ provider: engine() });
    const chart = (id: string, dataset: string, x: string, y: string) => ({
      type: "widget.add",
      payload: { id, type: "bar-chart", dataset, encoding: { x: { field: x }, y: { field: y } } },
    });
    const dataset = (id: string, table: string) => ({
      type: "dataset.add",
      payload: { id, source: "mem", query: { table } },
    });
    await call("execute", { commands: [chart("good", "rows", "region", "revenue")] });
    expect((await call("check_dashboard")).value).toEqual({
      ok: true,
      datasets: {
        rows: { rowCount: 2, truncated: false, fields: { region: "string", revenue: "integer" } },
      },
      problems: [],
    });
    const broken = await call("execute", {
      commands: [
        dataset("none", "empty"),
        dataset("gone", "missing"),
        chart("typo", "rows", "regoin", "revenue"),
        chart("text", "rows", "revenue", "region"),
        chart("blank", "none", "a", "b"),
        chart("failing", "gone", "a", "b"),
      ],
    });
    expect(broken.ok).toBe(true);
    const check = (await call("check_dashboard")).value;
    expect(check.ok).toBe(false);
    expect(check.problems.map((p: TaulerIssue) => [p.code, p.path])).toEqual([
      ["INVALID_FIELD_REFERENCE", "/widgets/typo/encoding/x/field"],
      ["FIELD_TYPE_MISMATCH", "/widgets/text/encoding/y/field"],
      ["EMPTY_DATASET", "/widgets/blank/dataset"],
      ["DATASET_FAILED", "/widgets/failing/dataset"],
    ]);
    expect(check.problems[1].details.fieldsThatFit).toEqual(["revenue"]);
  });

  it("lists connections with the query they take and the sources using them", async () => {
    const { call } = open({
      connections: async () => ({
        ok: true,
        connections: [
          {
            ref: "main",
            adapter: "memory",
            querySchema: { type: "object", properties: { table: { type: "string" } } },
          },
        ],
      }),
    });
    expect((await call("list_connections")).value).toEqual([
      { ref: "main", adapter: "memory", query: "{table?: string}", sources: ["mem"] },
    ]);
  });
});
