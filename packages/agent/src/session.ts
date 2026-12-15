import {
  builtinWidgets,
  type Command,
  type Dashboard,
  type DashboardDocument,
  describeCommands,
  describeWidget,
  HISTORY_LIMIT,
  issue,
  type TaulerIssue,
} from "@tauler/core";
import type { DatasetProvider } from "@tauler/data";
import { z } from "zod";
import { inspectDashboard } from "./inspect.js";
import { type AgentPolicy, permits } from "./policy.js";
import { MAX_PREVIEW_ROWS, previewDataset } from "./preview.js";

export type AuditEntry = Record<string, unknown>;
/** Who is calling, added to audit entries (e.g. a transport and a client address). */
export type CallContext = Record<string, string | undefined>;

/** A tool's result: `value` is JSON for the model; `ok: false` means the call failed. */
export interface ToolAnswer {
  ok: boolean;
  value: unknown;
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
  ) {
    if (!permits(policy.tools, spec.name)) return;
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
        "Overview of the dashboard: pages, variables, sources, datasets (with the variables they use and the widgets using them), widgets with positions, warnings, and the current revision.",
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

  tool(
    {
      name: "list_widget_types",
      title: "List widget types",
      description:
        "Every widget type: encoding channels, whether it needs a dataset, options as JSON Schema, default size.",
      annotations: READ,
      input: {},
    },
    async () => answer([...builtinWidgets.values()].map(describeWidget)),
  );

  tool(
    {
      name: "list_commands",
      title: "List commands",
      description:
        "Every command `execute` accepts: type, description and payload JSON Schema. Updates take JSON Merge Patches (null removes a key).",
      annotations: READ,
      input: {},
    },
    async () =>
      answer(
        describeCommands(
          [...dashboard.commands.values()].filter((c) => permits(policy.commands, c.type)),
        ),
      ),
  );

  tool(
    {
      name: "execute",
      title: "Change the dashboard",
      description:
        "Apply commands as one atomic, undoable transaction and save. All-or-nothing: on any error nothing changes and structured errors (code, message, JSON Pointer path) explain why. Use dryRun to validate first, and expectedRevision to avoid overwriting someone else's change.",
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
              document: result.document,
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
          })
        : failure(result.errors);
    },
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
        const ok = name === "undo" ? dashboard.undo() : dashboard.redo();
        await commit(audit, {}, ok);
        return answer({ ok, revision: dashboard.revision });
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
  }

  const offered = new Set(tools.map((t) => t.name));
  return {
    dashboard,
    tools,
    prompts: authoringPrompts({
      inspect: offered.has("inspect_document"),
      change: offered.has("execute") && !readOnly,
      dryRun: offered.has("execute"),
      preview: offered.has("preview_dataset"),
      describe: offered.has("describe_source"),
    }),
    read: (fn) =>
      enqueue(async () => {
        const problems = await before();
        if (problems.length > 0) throw new Error(problems.map((p) => p.message).join("\n"));
        return fn(dashboard);
      }),
  };
}

/** Step-by-step workflows that name only the tools offered. */
function authoringPrompts(can: {
  inspect: boolean;
  change: boolean;
  dryRun: boolean;
  preview: boolean;
  describe: boolean;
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
      description: "Build or extend the dashboard towards a goal, in small validated steps.",
      arguments: [
        { name: "goal", description: "What the dashboard should show or answer.", required: true },
      ],
      text: ({ goal }) =>
        `Build or extend the Tauler dashboard so that it meets this goal:\n\n${goal}\n\nWork in small, checked steps:\n${steps(
          [
            can.inspect &&
              "Call inspect_document to see pages, variables, sources, datasets and widgets, and note the revision.",
            can.describe &&
              "Call describe_source on the sources you need to learn their tables or collections and fields.",
            can.preview &&
              "Call preview_dataset to confirm the fields and values a widget will use before adding it.",
            "Read list_commands and list_widget_types for exact payloads.",
            "Send each change to execute with dryRun: true first, and fix any errors it reports (code and JSON Pointer path).",
            "Apply it with execute and expectedRevision set to the last revision you saw. On REVISION_CONFLICT, inspect again: someone else changed the dashboard.",
            can.inspect && "Finish with inspect_document and resolve its warnings.",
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
          can.preview &&
            "Call preview_dataset for the datasets widgets use; flag errors, empty results and fields with unexpected types.",
          "Check titles, number formats and colours for clarity and consistency.",
          can.dryRun
            ? "For each problem, propose the commands that fix it and validate them with execute and dryRun: true. Do not apply them unless asked."
            : "For each problem, describe the change that would fix it.",
        ])}`,
    });
  return prompts;
}
