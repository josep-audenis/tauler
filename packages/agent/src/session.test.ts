import { createDashboard, type DashboardDocument, type TaulerIssue } from "@tauler/core";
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

describe("agent session", () => {
  it("offers tools with JSON Schemas that reject unknown and invalid arguments", async () => {
    const { session, call } = open();
    expect(session.tools.map((t) => t.name)).toEqual([
      "inspect_document",
      "get_document",
      "list_widget_types",
      "list_commands",
      "execute",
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
    expect(dry.value.document.widgets.total.type).toBe("kpi");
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
    expect(text).toContain("dryRun: true");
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
});
