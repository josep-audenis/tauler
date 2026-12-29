import {
  builtinCommands,
  builtinWidgets,
  createDashboard,
  type DashboardDocument,
  issue,
  type TaulerIssue,
} from "@tauler/core";
import { createDataEngine, type DatasetProvider, memoryAdapter } from "@tauler/data";
import { describe, expect, it } from "vitest";
import {
  type AgentSessionOptions,
  type AuditEntry,
  checkDashboard,
  openAgentSession,
  type PictureRequest,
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
        mixed: [
          {
            name: "Done",
            n: 1,
            lat: "41.3",
            day: "2026-01-05",
            due: "2026-01-05",
            never: "2026-02-30",
            none: null,
          },
          {
            name: "Late",
            n: 2,
            lat: "40.4",
            day: "2026-01-06",
            due: "TBD",
            never: "2026-13-41",
            none: null,
          },
        ],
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
    const [only, ...others] = (await call("list_commands", { types: ["theme.update"] })).value;
    expect([only.type, typeof only.payload, others]).toEqual(["theme.update", "object", []]);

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
    const { call, saved, audit } = open();
    const fresh = { schemaVersion: 1, id: "new", metadata: { title: "New" } };
    expect((await call("replace_document", { document: fresh, dryRun: true })).ok).toBe(true);
    expect(saved).toHaveLength(0);
    expect((await call("replace_document", { document: { id: "x" } })).ok).toBe(false);
    const stale = await call("replace_document", { document: fresh, expectedRevision: 7 });
    expect(stale.value.errors[0].code).toBe("REVISION_CONFLICT");
    expect((await call("replace_document", { document: fresh })).ok).toBe(true);
    expect(saved.at(-1)?.sources).toEqual({});
    expect(audit.at(-1)).toMatchObject({ tool: "replace_document", ok: true });
    expect((await call("undo")).value.changed).toMatchObject({ id: "sales" });
    expect(saved.at(-1)?.id).toBe("sales");
  });

  it("replaces nothing in a read-only session", async () => {
    const { call, saved, dashboard } = open({ readOnly: true });
    const document = { schemaVersion: 1, id: "new", metadata: { title: "New" } };
    const refused = await call("replace_document", { document });
    expect(refused.value.errors[0].code).toBe("READ_ONLY");
    expect([saved.length, dashboard.document.id]).toEqual([0, "sales"]);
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

  it("has a page or a widget drawn with the data a viewer would get", async () => {
    const requests: PictureRequest[] = [];
    const picture = async (request: PictureRequest) => {
      requests.push(request);
      if (request.theme === "dark") throw new Error("The browser stopped.");
      return { data: "AAAA", mimeType: "image/png", width: 1200, height: 300 };
    };
    const { call } = open({ provider: engine(), picture });
    const empty = await call("view_dashboard");
    expect(empty.value.errors[0].code).toBe("NOT_FOUND");
    const table = (id: string, dataset: string, page: string) => ({
      type: "widget.add",
      payload: { id, type: "table", dataset, page },
    });
    const done = await call("execute", {
      commands: [
        { type: "page.add", payload: { id: "one", title: "One" } },
        { type: "page.add", payload: { id: "two", title: "Two" } },
        { type: "variable.add", payload: { id: "region", type: "string", multiple: true } },
        {
          type: "dataset.update",
          payload: {
            id: "rows",
            changes: {
              transforms: [
                { type: "filter", field: "region", operator: "in", value: { $var: "region" } },
              ],
            },
          },
        },
        {
          type: "dataset.add",
          payload: { id: "gone", source: "mem", query: { table: "missing" } },
        },
        table("list", "rows", "one"),
        table("broken", "gone", "one"),
        table("other", "gone", "two"),
        {
          type: "widget.add",
          payload: {
            id: "pick",
            type: "slicer",
            page: "one",
            dataset: "rows",
            encoding: { field: { field: "region" } },
            options: { variable: "region" },
          },
        },
      ],
    });
    expect(done.value.errors).toBeUndefined();

    const seen = await call("view_dashboard", { variables: { region: ["North"] } });
    expect(seen).toEqual({
      ok: true,
      value: { width: 1200, height: 300 },
      image: { data: "AAAA", mimeType: "image/png" },
    });
    const [first] = requests;
    expect(first).toMatchObject({ page: "one", variables: { region: ["North"] } });
    expect(
      first?.results.map((r) => [
        r.dataset,
        r.variables,
        r.result.ok ? r.result.frame.rowCount : r.result.errors.length,
      ]),
    ).toEqual([
      ["rows", { region: null }, 2], // the slicer still offers every region
      ["gone", { region: ["North"] }, 1],
      ["rows", { region: ["North"] }, 1],
    ]);

    await call("view_dashboard", { widget: "other" });
    expect(requests[1]).toMatchObject({ page: "two", widget: "other" });
    expect(requests[1]?.results.map((r) => r.dataset)).toEqual(["gone"]);

    const codes = async (args: object) =>
      (await call("view_dashboard", args)).value.errors.map((e: TaulerIssue) => [e.code, e.path]);
    expect(await codes({ page: "three" })).toEqual([["UNKNOWN_PAGE", "/page"]]);
    expect(await codes({ widget: "none" })).toEqual([["UNKNOWN_WIDGET", "/widget"]]);
    expect(await codes({ page: "two", widget: "list" })).toEqual([["UNKNOWN_WIDGET", "/widget"]]);
    expect(await codes({ variables: { nope: 1 } })).toEqual([
      ["UNKNOWN_VARIABLE", "/variables/nope"],
    ]);
    expect(requests).toHaveLength(2);
    expect(await codes({ theme: "dark" })).toEqual([["PICTURE_FAILED", ""]]);
  });

  it("reads the numbers each visual shows, filtered, and says why one shows none", async () => {
    const { call } = open({ provider: engine() });
    const add = (id: string, type: string, more: object) => ({
      type: "widget.add",
      payload: { id, type, dataset: "rows", page: "one", ...more },
    });
    const done = await call("execute", {
      commands: [
        { type: "page.add", payload: { id: "one", title: "One" } },
        { type: "page.add", payload: { id: "two", title: "Two" } },
        { type: "variable.add", payload: { id: "region", type: "string", multiple: true } },
        {
          type: "dataset.update",
          payload: {
            id: "rows",
            changes: {
              transforms: [
                { type: "filter", field: "region", operator: "in", value: { $var: "region" } },
              ],
            },
          },
        },
        {
          type: "dataset.add",
          payload: { id: "gone", source: "mem", query: { table: "missing" } },
        },
        add("total", "kpi", { title: "Total", encoding: { value: { field: "revenue" } } }),
        add("bars", "bar-chart", {
          encoding: { x: { field: "region" }, y: { field: "revenue" } },
        }),
        add("pick", "slicer", {
          encoding: { field: { field: "region" } },
          options: { variable: "region" },
        }),
        add("unbound", "pie-chart", {}),
        add("typo", "kpi", { encoding: { value: { field: "revenu" } } }),
        add("broken", "table", { dataset: "gone" }),
        add("narrow", "histogram", {
          encoding: { value: { field: "revenue" } },
          options: { width: 1e-9 },
        }),
        add("later", "matrix", {
          page: "two",
          encoding: { rows: { field: "region" }, values: { field: "revenue" } },
        }),
      ],
    });
    expect(done.value.errors).toBeUndefined();

    const read = (await call("read_dashboard")).value;
    expect(read).toMatchObject({ page: "one", variables: { region: [] } });
    const [total, bars, pick, ...failed] = read.widgets;
    expect(total).toEqual({
      id: "total",
      type: "kpi",
      title: "Total",
      rows: [{ value: 3 }],
      rowCount: 1,
    });
    expect(bars.rows).toEqual([
      { region: "North", revenue: 1 },
      { region: "South", revenue: 2 },
    ]);
    expect(pick).toEqual({ id: "pick", type: "slicer" });
    expect(
      failed.map((w: { id: string; errors: TaulerIssue[] }) => [w.id, w.errors[0]?.code]),
    ).toEqual([
      ["unbound", "MISSING_CHANNEL"],
      ["typo", "INVALID_FIELD_REFERENCE"],
      ["broken", expect.any(String)],
      ["narrow", "BIN_WIDTH_TOO_SMALL"],
    ]);

    const args = { widget: "bars", variables: { region: ["South"] }, limit: 1 };
    expect((await call("read_dashboard", args)).value).toEqual({
      page: "one",
      variables: { region: ["South"] },
      widgets: [
        { id: "bars", type: "bar-chart", rows: [{ region: "South", revenue: 2 }], rowCount: 1 },
      ],
    });
    const cut = (await call("read_dashboard", { widget: "bars", limit: 1 })).value.widgets[0];
    expect([cut.rows.length, cut.rowCount]).toEqual([1, 2]);
    const [later] = (await call("read_dashboard", { page: "two", limit: 1 })).value.widgets;
    expect(later).toMatchObject({ rowCount: 2, totals: [{ revenue: 3 }], totalsCount: 1 });
    expect((await call("read_dashboard", { page: "none" })).value.errors[0].code).toBe(
      "UNKNOWN_PAGE",
    );
    const { session } = open({
      provider: engine(),
      policy: { tools: { deny: ["preview_dataset"] } },
    });
    expect(session.tools.map((t) => t.name)).not.toContain("read_dashboard");
  });

  it("offers pictures only with someone to draw them, data, and leave to see it", () => {
    const provider = engine();
    const picture = async () => ({ data: "", mimeType: "image/png", width: 1, height: 1 });
    const connections = async () => ({ ok: true as const, connections: [] });
    const offers = (options: AgentSessionOptions) => {
      const { session } = open({ connections, ...options });
      const offered = session.tools.some((t) => t.name === "view_dashboard");
      const named = [session.instructions, ...session.prompts.map((p) => p.text({ goal: "x" }))];
      expect(named.map((text) => text.includes("view_dashboard"))).toEqual(
        named.map(() => offered),
      );
      expect(session.instructions.length).toBeLessThan(2000);
      return offered;
    };
    expect(offers({ provider, picture })).toBe(true);
    expect(offers({ provider, picture, readOnly: true })).toBe(true);
    expect(offers({ provider })).toBe(false);
    expect(offers({ picture })).toBe(false);
    for (const deny of ["view_dashboard", "preview_dataset"])
      expect(offers({ provider, picture, policy: { tools: { deny: [deny] } } })).toBe(false);
  });

  it("checks values, not only types: what draws is fine, what cannot draw is not", async () => {
    const { call } = open({ provider: engine() });
    const add = (id: string, type: string, fields: Record<string, string>, options = {}) => ({
      type: "widget.add",
      payload: {
        id,
        type,
        dataset: "mixed",
        encoding: Object.fromEntries(Object.entries(fields).map(([c, field]) => [c, { field }])),
        options,
      },
    });
    const problems = async (...commands: unknown[]) => {
      const done = await call("execute", { commands });
      expect(done.value.errors).toBeUndefined();
      const { value } = await call("check_dashboard");
      await call("undo");
      return value.problems.map((p: TaulerIssue) => p.path);
    };
    await call("execute", {
      commands: [
        { type: "dataset.add", payload: { id: "mixed", source: "mem", query: { table: "mixed" } } },
      ],
    });
    expect(
      await problems(
        add("last", "kpi", { value: "name" }, { aggregate: "last" }),
        add("count", "kpi", { value: "name" }, { aggregate: "count" }),
        add("cells", "matrix", { rows: "n", values: "name" }, { aggregate: "first" }),
        add("counted", "gauge", { value: "name" }, { aggregate: "countDistinct" }),
        add("line", "line-chart", { x: "day", y: "lat" }),
        add("area", "area-chart", { x: "day", y: "lat" }),
        add("pins", "pin-map", { latitude: "lat", longitude: "lat" }),
        add("plan", "timeline", { label: "name", start: "due", end: "none" }),
        add("cloud", "scatter-chart", { x: "n", y: "lat", size: "none" }),
        add("sized", "pin-map", { latitude: "lat", longitude: "lat", size: "none" }),
      ),
    ).toEqual([]);
    expect(
      await problems(
        add("ranges", "histogram", { value: "name" }, { aggregate: "count" }),
        add("trend", "kpi", { value: "n", date: "name" }, { aggregate: "count" }),
        add("dots", "scatter-chart", { x: "name", y: "n" }),
        add("sizes", "scatter-chart", { x: "n", y: "n", size: "lat" }),
        add("blank", "kpi", { value: "none" }),
        add("dial", "gauge", { value: "name" }, { aggregate: "last" }),
        add(
          "heat",
          "heatmap",
          { rows: "n", columns: "day", values: "name" },
          { aggregate: "first" },
        ),
        add("bars", "bar-chart", { x: "day", y: "lat" }),
        add("names", "line-chart", { x: "name", y: "lat" }),
        add("undated", "timeline", { label: "name", start: "none", end: "due" }),
        add("impossible", "timeline", { label: "name", start: "never", end: "due" }),
        add("list", "table", {}, { columns: ["name", "nope"] }),
      ),
    ).toEqual([
      "/widgets/ranges/encoding/value/field",
      "/widgets/trend/encoding/date/field",
      "/widgets/dots/encoding/x/field",
      "/widgets/sizes/encoding/size/field",
      "/widgets/blank/encoding/value/field",
      "/widgets/dial/encoding/value/field",
      "/widgets/heat/encoding/values/field",
      "/widgets/bars/encoding/y/field",
      "/widgets/names/encoding/y/field",
      "/widgets/undated/encoding/start/field",
      "/widgets/impossible/encoding/start/field",
      "/widgets/list/options/columns/1",
    ]);
  });

  it("checks with the variables given, and says when it ran out of time", async () => {
    const seen: unknown[] = [];
    const dashboard = sample();
    const provider: Required<DatasetProvider> = {
      ...engine(),
      runDataset: (_doc, _id, options) => {
        seen.push(options?.variables);
        return new Promise((resolve) =>
          options?.signal?.addEventListener("abort", () =>
            resolve({ ok: false, errors: [issue("X", "Cancelled.", "")] }),
          ),
        );
      },
    };
    const check = await checkDashboard(provider, dashboard, {
      variables: { region: "North" },
      timeoutMs: 10,
    });
    expect(seen).toEqual([{ region: "North" }]);
    expect(check.datasets.rows).toMatchObject({ errors: [{ code: "TIMEOUT" }] });
    const { call } = open({ provider });
    void call("check_dashboard", { variables: { region: "South" } });
    await expect.poll(() => seen[1]).toEqual({ region: "South" });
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
            queryGuide: "Tables are in upper case.",
          },
        ],
      }),
    });
    expect((await call("list_connections")).value).toEqual([
      {
        ref: "main",
        adapter: "memory",
        query: "{table?: string}",
        guide: "Tables are in upper case.",
        sources: ["mem"],
      },
    ]);
  });
});
