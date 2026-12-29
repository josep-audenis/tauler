import {
  type Command,
  type Dashboard,
  type DashboardDocument,
  describeCommands,
  describeWidget,
  HISTORY_LIMIT,
  issue,
  optionsJsonSchema,
  type TaulerIssue,
  type WidgetDefinition,
} from "@tauler/core";
import type { ConnectionList, DatasetProvider } from "@tauler/data";
import { z } from "zod";
import { changedEntries } from "./changed.js";
import { checkDashboard } from "./check.js";
import { inspectDashboard } from "./inspect.js";
import { instructions } from "./instructions.js";
import { type Picture, type PictureRequest, viewDashboard } from "./picture.js";
import { type AgentPolicy, permits } from "./policy.js";
import { MAX_PREVIEW_ROWS, previewDataset } from "./preview.js";
import { optionsShape, shape, sharedShapes } from "./shape.js";
import { readDashboard } from "./values.js";

export type AuditEntry = Record<string, unknown>;
/** Who is calling, added to audit entries (e.g. a transport and a client address). */
export type CallContext = Record<string, string | undefined>;

/** A tool's result: `value` is JSON for the model; `ok: false` means the call failed. */
export interface ToolAnswer {
  ok: boolean;
  value: unknown;
  /** Shown to the model next to the value: base64 and its MIME type. */
  image?: { data: string; mimeType: string };
}

export interface AgentTool {
  name: string;
  title: string;
  description: string;
  /** JSON Schema of the arguments, as they are checked: no property it does not name. */
  inputSchema: Record<string, unknown>;
  /** MCP-style hints: whether the tool changes nothing, and whether it reaches outside data. */
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean; openWorldHint: boolean };
  /** Check the arguments, then run in the session's queue. Never throws for bad input. */
  call(args: unknown, context?: CallContext): Promise<ToolAnswer>;
}

export interface AgentPrompt {
  name: string;
  title: string;
  description: string;
  arguments: { name: string; description: string; required: boolean }[];
  /** The prompt's text for these arguments. */
  text(args: Record<string, string>): string;
}

export interface AgentSessionOptions {
  /** Refuse every change; `execute` only accepts dry runs. Same as `policy.readOnly`. */
  readOnly?: boolean;
  /** Which tools are offered and which command types `execute` accepts. */
  policy?: AgentPolicy | undefined;
  /** Dataset access for previews and source discovery; without it those tools are not offered. */
  provider?: Required<DatasetProvider> | undefined;
  /** The connections a new source may name; without it `list_connections` is not offered. */
  connections?: ((options: { signal: AbortSignal }) => Promise<ConnectionList>) | undefined;
  /**
   * Draws a page or a widget, for `view_dashboard`: `createPictures` of `@tauler/picture`, say.
   * Without it, or without a provider, that tool is not offered.
   */
  picture?: ((request: PictureRequest) => Promise<Picture>) | undefined;
  /** Receives one entry per change attempt, refusal and dry run. */
  audit?: (entry: AuditEntry) => void;
  /**
   * Runs before every call, in the queue: e.g. take in edits made to a file by someone else
   * (with `dashboard.replace`). Issues returned fail the call without running it.
   */
  beforeCall?: () => Promise<TaulerIssue[]>;
  /** Persists the document after every committed change (execute, undo, redo). */
  save?: (document: DashboardDocument) => Promise<void>;
}

export interface AgentSession {
  readonly dashboard: Dashboard;
  /** The tools this session offers: those the policy permits, data tools only with a provider. */
  readonly tools: readonly AgentTool[];
  /** How to work with these tools, for the model's system prompt. Names only tools offered. */
  readonly instructions: string;
  /** Authoring workflows; they mention only tools the session offers. */
  readonly prompts: readonly AgentPrompt[];
  /** Run `fn` in the call queue after `beforeCall`; rejects with the issues' messages. */
  read<T>(fn: (dashboard: Dashboard) => T): Promise<T>;
}

const failure = (errors: TaulerIssue[]): ToolAnswer => ({
  ok: false,
  value: { ok: false, errors },
});

const READ = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const DATA = { readOnlyHint: true, openWorldHint: true } as const;

/**
 * A session over one dashboard for an agent. Every change is a validated command (atomic,
 * revision-checked, undoable); calls run one at a time, so each sees the previous one's result.
 * Platform-free: the host supplies persistence (`save`, `beforeCall`), data and auditing.
 */
export function openAgentSession(
  dashboard: Dashboard,
  options: AgentSessionOptions = {},
): AgentSession {
  const policy = options.policy ?? {};
  const readOnly = options.readOnly === true || policy.readOnly === true;
  const sink = options.audit ?? (() => {});
  const provider = options.provider;

  /**
   * Mirror of the undo history with what each step did, so undo and redo can be held to the
   * command policy. A `replace` (an outside edit taken in by the host) is opaque: under a
   * command policy it cannot be undone or redone here.
   */
  type Step = { types: string[] } | { outside: true };
  const undoSteps: Step[] = [];
  const redoSteps: Step[] = [];
  dashboard.subscribe((event) => {
    if (event.origin === "undo") {
      const step = undoSteps.pop();
      if (step) redoSteps.push(step);
    } else if (event.origin === "redo") {
      const step = redoSteps.pop();
      if (step) undoSteps.push(step);
    } else {
      undoSteps.push(
        event.origin === "replace"
          ? { outside: true }
          : { types: event.commands.map((c) => c.type) },
      );
      if (undoSteps.length > HISTORY_LIMIT) undoSteps.shift();
      redoSteps.length = 0;
    }
  });
  const stepPermitted = (step: Step | undefined) =>
    !step ||
    !policy.commands ||
    ("types" in step && step.types.every((t) => permits(policy.commands, t)));

  let queue: Promise<unknown> = Promise.resolve();
  function enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn);
    queue = run.catch(() => undefined);
    return run;
  }
  const before = async () => (options.beforeCall ? options.beforeCall() : []);

  const tools: AgentTool[] = [];
  function tool<S extends z.ZodRawShape>(
    spec: Omit<AgentTool, "call" | "inputSchema"> & { input: S },
    run: (args: z.infer<z.ZodObject<S>>, audit: (entry: AuditEntry) => void) => Promise<ToolAnswer>,
    /** A tool this one can stand in for: denying that one denies this one too. */
    standsInFor?: string,
  ) {
    if (!permits(policy.tools, spec.name)) return;
    if (standsInFor && !permits({ deny: policy.tools?.deny }, standsInFor)) return;
    const schema = z.strictObject(spec.input);
    const { input: _input, ...rest } = spec;
    tools.push({
      ...rest,
      inputSchema: z.toJSONSchema(schema) as Record<string, unknown>,
      call: (args, context = {}) => {
        const parsed = schema.safeParse(args ?? {});
        if (!parsed.success)
          return Promise.resolve(
            failure(
              parsed.error.issues.map((i) =>
                issue("INVALID_ARGUMENTS", i.message, `/${i.path.join("/")}`),
              ),
            ),
          );
        const audit = (entry: AuditEntry) =>
          sink({ time: new Date().toISOString(), ...context, tool: spec.name, ...entry });
        return enqueue(async () => {
          const problems = await before();
          return problems.length > 0 ? failure(problems) : run(parsed.data, audit);
        });
      },
    });
  }
  const answer = (value: unknown): ToolAnswer => ({ ok: true, value });
  const refuse = (audit: (e: AuditEntry) => void, details: AuditEntry, errors: TaulerIssue[]) => {
    audit({ ...details, ok: false, errors: errors.map((e) => e.code) });
    return failure(errors);
  };
  async function commit(
    audit: (e: AuditEntry) => void,
    details: AuditEntry,
    ok: boolean,
    errors?: TaulerIssue[],
  ) {
    if (ok) await options.save?.(dashboard.document);
    audit({
      ...details,
      ok,
      revision: dashboard.revision,
      ...(errors ? { errors: errors.map((e) => e.code) } : {}),
    });
  }

  tool(
    {
      name: "inspect_document",
      title: "Inspect dashboard",
      description:
        "Overview of the dashboard: grid, pages, variables, sources, datasets (with the variables they use and the widgets using them), widgets with their fields and positions, warnings, and the current revision.",
      annotations: READ,
      input: {},
    },
    async () => answer({ revision: dashboard.revision, ...inspectDashboard(dashboard) }),
  );

  tool(
    {
      name: "get_document",
      title: "Get dashboard document",
      description:
        "The full dashboard JSON document and its revision (pass it as expectedRevision to execute).",
      annotations: READ,
      input: {},
    },
    async () => answer({ revision: dashboard.revision, document: dashboard.document }),
  );

  /** Entries of a registry by name, or the issue naming those there are. */
  function pick<T>(registry: Map<string, T>, types: string[], code: string, what: string) {
    const unknown = types.filter((t) => !registry.has(t));
    return unknown.length > 0
      ? failure([
          issue(code, `No ${what} "${unknown.join('", "')}".`, "/types", {
            available: [...registry.keys()],
          }),
        ])
      : answer(types.map((t) => registry.get(t)));
  }

  tool(
    {
      name: "list_widget_types",
      title: "List widget types",
      description:
        "Every widget type with its encoding channels (* is required), options (as a TypeScript type), default size and whether clicking it can set a variable. With types, those types' options as JSON Schema: limits, defaults and what each option does.",
      annotations: READ,
      input: { types: z.array(z.string()).min(1).max(5).optional() },
    },
    async ({ types }) => {
      if (types)
        return pick(
          new Map([...dashboard.widgets].map(([type, def]) => [type, describeWidget(def)])),
          types,
          "UNKNOWN_WIDGET_TYPE",
          "widget type",
        );
      return answer({
        shared: sharedShapes(),
        widgets: [...dashboard.widgets.values()].map(widgetSummary),
      });
    },
  );

  tool(
    {
      name: "list_commands",
      title: "List commands",
      description:
        'Every command `execute` accepts, with its payload as a TypeScript type ("patch of T": a JSON Merge Patch, any key left out or null to remove it). With types, those commands\' payloads as JSON Schema: limits, expression syntax and descriptions.',
      annotations: READ,
      input: { types: z.array(z.string()).min(1).max(5).optional() },
    },
    async ({ types }) => {
      const commands = describeCommands(
        [...dashboard.commands.values()].filter((c) => permits(policy.commands, c.type)),
      );
      return types
        ? pick(new Map(commands.map((c) => [c.type, c])), types, "UNKNOWN_COMMAND", "command")
        : answer(commands.map((c) => ({ ...c, payload: shape(c.payload) })));
    },
  );

  tool(
    {
      name: "execute",
      title: "Change the dashboard",
      description: `Apply commands as one atomic, undoable transaction and save. All or nothing: on any error nothing changes and the errors (code, message, JSON Pointer path) say why. Send related commands together; a later one can use an id an earlier one adds. Returns what changed, so there is no need to read again. dryRun validates without changing; expectedRevision refuses when someone else changed the dashboard.
Example: {"commands":[{"type":"widget.add","payload":{"id":"by_region","type":"bar-chart","title":"Revenue by region","dataset":"sales","encoding":{"x":{"field":"region"},"y":{"field":"revenue"}},"position":{"x":0,"y":0,"w":6,"h":4}}}]}`,
      annotations: WRITE,
      input: {
        commands: z
          .array(z.object({ type: z.string().min(1), payload: z.unknown() }))
          .min(1)
          .max(100),
        dryRun: z.boolean().optional(),
        expectedRevision: z.int().min(0).optional(),
      },
    },
    async ({ commands, dryRun, expectedRevision }, audit) => {
      const types = commands.map((c) => c.type);
      const details = { commands: types, ...(dryRun ? { dryRun: true } : {}) };
      const denied = types.flatMap((type, i) =>
        permits(policy.commands, type)
          ? []
          : [
              issue(
                "COMMAND_NOT_ALLOWED",
                `This session's policy does not permit "${type}" commands.`,
                `/commands/${i}/type`,
              ),
            ],
      );
      if (denied.length > 0) return refuse(audit, details, denied);
      if (readOnly && !dryRun)
        return refuse(audit, details, [
          issue("READ_ONLY", "This session is read-only: only dryRun is allowed.", ""),
        ]);
      const start = dashboard.document;
      const result = dashboard.transaction(commands as Command[], {
        ...(dryRun ? { dryRun } : {}),
        ...(expectedRevision !== undefined ? { expectedRevision } : {}),
      });
      if (dryRun) {
        audit({ ...details, ok: result.ok });
        return result.ok
          ? answer({
              ok: true,
              dryRun: true,
              results: result.results,
              warnings: result.warnings,
              changed: changedEntries(start, result.document),
            })
          : failure(result.errors);
      }
      await commit(audit, details, result.ok, result.ok ? undefined : result.errors);
      return result.ok
        ? answer({
            ok: true,
            revision: result.revision,
            results: result.results,
            warnings: result.warnings,
            changed: changedEntries(start, result.document),
          })
        : failure(result.errors);
    },
  );

  // A whole document may hold anything: not offered under a command policy, which could not check it.
  if (!policy.commands)
    tool(
      {
        name: "replace_document",
        title: "Replace the dashboard",
        description:
          'Swap in a whole dashboard document (an import, or a fresh start: {"schemaVersion":1,"id":"sales","metadata":{"title":"Sales"}}) as one undoable change, and save. For anything smaller use execute.',
        annotations: WRITE,
        input: {
          document: z.record(z.string(), z.json()),
          dryRun: z.boolean().optional(),
          expectedRevision: z.int().min(0).optional(),
        },
      },
      async ({ document, dryRun, expectedRevision }, audit) => {
        const details = dryRun ? { dryRun: true } : {};
        if (readOnly && !dryRun)
          return refuse(audit, details, [
            issue("READ_ONLY", "This session is read-only: only dryRun is allowed.", ""),
          ]);
        const result = dashboard.replace(document, {
          ...(dryRun ? { dryRun } : {}),
          ...(expectedRevision !== undefined ? { expectedRevision } : {}),
        });
        if (!result.ok) return refuse(audit, details, result.errors);
        if (dryRun) audit({ ...details, ok: true });
        else await commit(audit, details, true);
        return answer({
          ok: true,
          ...details,
          revision: dashboard.revision,
          warnings: result.warnings,
        });
      },
      "execute",
    );

  for (const [name, label] of [
    ["undo", "Undo the last change"],
    ["redo", "Redo the last undone change"],
  ] as const)
    tool(
      {
        name,
        title: label,
        description: `${label} and save. Returns ok: false when there is nothing to ${name}.`,
        annotations: WRITE,
        input: {},
      },
      async (_args, audit) => {
        if (readOnly)
          return refuse(audit, {}, [issue("READ_ONLY", "This session is read-only.", "")]);
        if (!stepPermitted(name === "undo" ? undoSteps.at(-1) : redoSteps.at(-1)))
          return refuse(audit, {}, [
            issue(
              "COMMAND_NOT_ALLOWED",
              `The change to ${name} was made outside this session or uses command types its policy does not permit.`,
              "",
            ),
          ]);
        const start = dashboard.document;
        const ok = name === "undo" ? dashboard.undo() : dashboard.redo();
        await commit(audit, {}, ok);
        return answer({
          ok,
          revision: dashboard.revision,
          changed: changedEntries(start, dashboard.document),
        });
      },
    );

  const listConnections = options.connections;
  if (listConnections)
    tool(
      {
        name: "list_connections",
        title: "List connections",
        description:
          "The connections a source can use, with their adapter, the query its datasets take and the sources that use them. Add one with source.add {id, adapter, connectionRef: ref}, then describe_source.",
        annotations: DATA,
        input: {},
      },
      async () => {
        const result = await listConnections({ signal: AbortSignal.timeout(30_000) });
        if (!result.ok) return failure(result.errors);
        const sources = Object.entries(dashboard.document.sources);
        return answer(
          result.connections.map(({ querySchema, queryGuide, ...c }) => ({
            ...c,
            ...(querySchema ? { query: shape(querySchema) } : {}),
            ...(queryGuide ? { guide: queryGuide } : {}),
            sources: sources.filter(([, s]) => s.connectionRef === c.ref).map(([id]) => id),
          })),
        );
      },
    );
  if (provider) {
    tool(
      {
        name: "preview_dataset",
        title: "Preview a dataset",
        description: `Run a dataset (read-only, row and time limited) and return its fields and first rows (default 50, max ${MAX_PREVIEW_ROWS}). Pass variables to see the result as a slicer would filter it.`,
        annotations: DATA,
        input: {
          datasetId: z.string().min(1),
          variables: z.record(z.string(), z.json()).optional(),
          limit: z.int().min(1).max(MAX_PREVIEW_ROWS).optional(),
        },
      },
      async ({ datasetId, variables, limit }) => {
        const result = await previewDataset(provider, dashboard.document, datasetId, {
          ...(variables ? { variables } : {}),
          ...(limit ? { limit } : {}),
        });
        return result.ok ? answer(result) : failure(result.errors);
      },
    );
    tool(
      {
        name: "describe_source",
        title: "Describe a source",
        description:
          "List what a source contains (tables, collections, fields) with a starter query for each.",
        annotations: DATA,
        input: { sourceId: z.string().min(1) },
      },
      async ({ sourceId }) => {
        const result = await provider.describeSource(dashboard.document, sourceId, {
          signal: AbortSignal.timeout(30_000),
        });
        return result.ok ? answer(result.description) : failure(result.errors);
      },
    );
    tool(
      {
        name: "check_dashboard",
        title: "Check the dashboard's data",
        description:
          "Run every dataset and report what a viewer would see go wrong: failing queries, fields a dataset does not have, text where a chart needs numbers or dates, empty results, incomplete widgets. Returns each dataset's fields and row count, no rows. Pass variables to check it filtered.",
        annotations: DATA,
        input: { variables: z.record(z.string(), z.json()).optional() },
      },
      async ({ variables }) =>
        answer(await checkDashboard(provider, dashboard, variables ? { variables } : {})),
      "preview_dataset",
    );
    tool(
      {
        name: "read_dashboard",
        title: "Read the numbers shown",
        description: `The numbers each visual of a page shows (the first page unless you name one), as rows: a KPI's value, every bar, slice or cell, with the totals a visual adds. Not rounded as on screen; null where nothing is drawn. First rows of each (limit: default 20, max ${MAX_PREVIEW_ROWS}); rowCount tells how many there are. Pass widget for one visual, variables to read it as a slicer would filter it.`,
        annotations: DATA,
        input: {
          page: z.string().min(1).optional(),
          widget: z.string().min(1).optional(),
          variables: z.record(z.string(), z.json()).optional(),
          limit: z.int().min(1).max(MAX_PREVIEW_ROWS).optional(),
        },
      },
      async (args) => {
        const result = await readDashboard(provider, dashboard, args);
        return result.ok ? answer(result.value) : failure(result.errors);
      },
      "preview_dataset",
    );
    const draw = options.picture;
    if (draw)
      tool(
        {
          name: "view_dashboard",
          title: "See the dashboard",
          description:
            "A picture of a page (the first unless you name one) as a viewer sees it, 1200 pixels wide, or of one widget at the size it has there. Shows what data checks cannot: text that is cut off or overlaps, legends that crowd a chart, visuals too small to read. Pass variables to see it filtered.",
          annotations: DATA,
          input: {
            page: z.string().min(1).optional(),
            widget: z.string().min(1).optional(),
            variables: z.record(z.string(), z.json()).optional(),
            theme: z.enum(["light", "dark"]).optional(),
          },
        },
        async (args) => {
          const result = await viewDashboard(provider, draw, dashboard.document, args);
          if (!result.ok) return failure(result.errors);
          const { data, mimeType, ...size } = result.picture;
          return { ...answer(size), image: { data, mimeType } };
        },
        "preview_dataset",
      );
  }

  const offered = new Set(tools.map((t) => t.name));
  return {
    dashboard,
    tools,
    instructions: instructions(offered, readOnly),
    prompts: authoringPrompts({
      inspect: offered.has("inspect_document"),
      change: offered.has("execute") && !readOnly,
      dryRun: offered.has("execute"),
      preview: offered.has("preview_dataset"),
      describe: offered.has("describe_source"),
      connections: offered.has("list_connections"),
      check: offered.has("check_dashboard"),
      read: offered.has("read_dashboard"),
      view: offered.has("view_dashboard"),
    }),
    read: (fn) =>
      enqueue(async () => {
        const problems = await before();
        if (problems.length > 0) throw new Error(problems.map((p) => p.message).join("\n"));
        return fn(dashboard);
      }),
  };
}

function widgetSummary(def: WidgetDefinition) {
  return {
    type: def.type,
    description: def.description,
    channels: Object.fromEntries(
      Object.entries(def.channels).map(([name, c]) => [
        `${name}${c.required ? "*" : ""}`,
        `${c.accepts ? `${c.accepts.join("|")}: ` : ""}${c.description}`,
      ]),
    ),
    options: optionsShape(optionsJsonSchema(def)),
    size: `${def.defaultSize.w}x${def.defaultSize.h}`,
    ...(def.requiresDataset ? {} : { requiresDataset: false }),
    ...(def.clickable ? { clickable: true } : {}),
  };
}

/** Step-by-step workflows that name only the tools offered. */
function authoringPrompts(can: {
  inspect: boolean;
  change: boolean;
  dryRun: boolean;
  preview: boolean;
  describe: boolean;
  connections: boolean;
  check: boolean;
  read: boolean;
  view: boolean;
}): AgentPrompt[] {
  const steps = (lines: (string | false)[]) =>
    lines
      .filter((l): l is string => l !== false)
      .map((l, i) => `${i + 1}. ${l}`)
      .join("\n");
  const prompts: AgentPrompt[] = [];
  if (can.change)
    prompts.push({
      name: "build_dashboard",
      title: "Build a dashboard",
      description: "Build or extend the dashboard towards a goal, in few validated steps.",
      arguments: [
        { name: "goal", description: "What the dashboard should show or answer.", required: true },
      ],
      text: ({ goal }) =>
        `Build or extend the Tauler dashboard so that it meets this goal:\n\n${goal}\n\nWork in few, checked steps:\n${steps(
          [
            can.inspect &&
              "Call inspect_document to see pages, variables, sources, datasets and widgets, and note the revision.",
            can.connections &&
              "Call list_connections when the data needed has no source yet, and add one with source.add.",
            can.describe &&
              "Call describe_source on the sources you need to learn their tables or collections and fields.",
            can.preview &&
              "Call preview_dataset to confirm the fields and values a widget will use before adding it.",
            "Read list_commands and list_widget_types for exact payloads.",
            "Send related changes together in one execute. On an error nothing changed: fix what it reports (code and JSON Pointer path) and send it again. On REVISION_CONFLICT, inspect again: someone else changed the dashboard.",
            can.check
              ? "Finish with check_dashboard and fix the problems it reports."
              : can.inspect && "Finish with inspect_document and resolve its warnings.",
            can.view &&
              "Look at each page with view_dashboard. Fix text that is cut off or overlaps and visuals too small to read, and look again.",
          ],
        )}\n\nNever put credentials, hosts or connection strings in the document: sources name a connectionRef that the gateway resolves.`,
    });
  if (can.inspect)
    prompts.push({
      name: "review_dashboard",
      title: "Review the dashboard",
      description: "Find problems in the dashboard and propose fixes without applying them.",
      arguments: [],
      text: () =>
        `Review the Tauler dashboard and report problems, most important first:\n${steps([
          "Call inspect_document and explain each warning: which widget, dataset or variable it concerns and why it matters.",
          "Check that every dataset is used, every widget has the data its encoding needs, and no widget is too small to read.",
          can.check &&
            "Call check_dashboard: failing queries, missing fields and empty results come first.",
          can.read
            ? "Call read_dashboard for each page; flag numbers that look wrong."
            : can.preview &&
              "Call preview_dataset for the datasets widgets use; flag values that look wrong.",
          can.view &&
            "Look at each page with view_dashboard; flag text that is cut off or overlaps and visuals too small to read.",
          "Check titles, number formats and colours for clarity and consistency.",
          can.dryRun
            ? "For each problem, propose the commands that fix it and validate them with execute and dryRun: true. Do not apply them unless asked."
            : "For each problem, describe the change that would fix it.",
        ])}`,
    });
  return prompts;
}
