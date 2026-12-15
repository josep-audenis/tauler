import { appendFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  builtinWidgets,
  type Command,
  type Dashboard,
  describeCommands,
  describeWidget,
  HISTORY_LIMIT,
  issue,
  openDashboard,
  type TaulerIssue,
} from "@tauler/core";
import { z } from "zod";
import { type DataAccess, MAX_PREVIEW_ROWS, previewDataset } from "./data.js";
import { hashText, loadDocument, saveDocument } from "./document.js";
import { inspectDashboard } from "./inspect.js";
import { type McpPolicy, permits } from "./policy.js";
import { SCHEMAS } from "./schemas.js";

export type AuditEntry = Record<string, unknown>;

export interface McpOptions {
  /** The dashboard document file this server reads and edits. */
  path: string;
  /** Refuse every change; `execute` only accepts dry runs. Same as `policy.readOnly`. */
  readOnly?: boolean;
  /** Which tools are offered and which command types `execute` accepts. */
  policy?: McpPolicy | undefined;
  /** Data access for previews and source discovery; without it those tools are not offered. */
  data?: DataAccess | undefined;
  /** Receives one entry per change attempt. Default: a JSON line on stderr. */
  audit?: (entry: AuditEntry) => void;
}

/** Who is calling, added to audit entries (e.g. the HTTP client's address). */
export type CallContext = Record<string, string | undefined>;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const reply = (value: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
});
const failure = (errors: TaulerIssue[]): ToolResult => ({
  ...reply({ ok: false, errors }),
  isError: true,
});

const READ = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

/** Appends audit entries as JSON lines to a file (created owner-only). Synchronous: in order. */
export function auditToFile(path: string): (entry: AuditEntry) => void {
  return (entry) => appendFileSync(path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
}

/**
 * Load the document once and return a factory of MCP servers over it. Every server shares the
 * document, its undo history and one call queue, so several HTTP clients see each other's
 * changes in order. A thin wrapper: changes are the same validated commands the SDK and editor
 * use (atomic, revision-checked, undoable); data goes through a gateway.
 */
export async function createMcpServerFactory(
  options: McpOptions,
): Promise<(context?: CallContext) => McpServer> {
  const loaded = await loadDocument(options.path);
  if (!loaded.ok) throw new Error(loaded.errors.map((e) => e.message).join("\n"));
  const dashboard: Dashboard = loaded.value.dashboard;
  let hash = loaded.value.hash;
  const policy = options.policy ?? {};
  const readOnly = options.readOnly === true || policy.readOnly === true;
  const sink =
    options.audit ?? ((entry: AuditEntry) => process.stderr.write(`${JSON.stringify(entry)}\n`));

  /**
   * Mirror of the undo history with what each step did, so undo and redo can be held to the
   * command policy. Edits from outside the server are opaque: under a command policy they
   * cannot be undone or redone through it.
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

  /**
   * Pick up edits made to the file by someone else as one undoable `replace`: the revision moves,
   * so a client still holding the old revision gets REVISION_CONFLICT instead of overwriting.
   */
  async function sync(): Promise<TaulerIssue[]> {
    let text: string;
    try {
      text = await readFile(options.path, "utf8");
    } catch (error) {
      return [issue("READ_ERROR", `Cannot read ${options.path}: ${(error as Error).message}`, "")];
    }
    if (hashText(text) === hash) return [];
    const opened = openDashboard(text, { widgets: dashboard.widgets });
    if (!opened.ok)
      return opened.errors.map((e) => ({
        ...e,
        message: `File changed on disk and is invalid: ${e.message}`,
      }));
    const replaced = dashboard.replace(opened.value.document);
    if (!replaced.ok) return replaced.errors;
    hash = hashText(text);
    return [];
  }

  // One call at a time across all clients: each sees the result of the previous one, and saves
  // never race.
  let queue: Promise<unknown> = Promise.resolve();
  function enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn);
    queue = run.catch(() => undefined);
    return run;
  }
  const synced =
    <A>(fn: (args: A) => Promise<ToolResult>) =>
    (args: A): Promise<ToolResult> =>
      enqueue(async () => {
        const problems = await sync();
        return problems.length > 0 ? failure(problems) : fn(args);
      });
  const syncedRead = <T>(fn: () => T) =>
    enqueue(async () => {
      const problems = await sync();
      if (problems.length > 0) throw new Error(problems.map((p) => p.message).join("\n"));
      return fn();
    });

  return (context: CallContext = {}) => {
    const audit = (entry: AuditEntry) =>
      sink({ time: new Date().toISOString(), ...context, ...entry });
    const refuse = (tool: string, details: AuditEntry, errors: TaulerIssue[]) => {
      audit({ tool, ...details, ok: false, errors: errors.map((e) => e.code) });
      return failure(errors);
    };
    async function commit(tool: string, details: AuditEntry, ok: boolean, errors?: TaulerIssue[]) {
      if (ok) hash = await saveDocument(options.path, dashboard.document);
      audit({
        tool,
        ...details,
        ok,
        revision: dashboard.revision,
        ...(errors ? { errors: errors.map((e) => e.code) } : {}),
      });
    }

    const offer = (tool: string) => permits(policy.tools, tool);
    const data = options.data;
    const server = new McpServer({ name: "tauler", version: "0.1.0" });

    if (offer("inspect_document"))
      server.registerTool(
        "inspect_document",
        {
          title: "Inspect dashboard",
          description:
            "Overview of the dashboard: pages, variables, sources, datasets (with the variables they use and the widgets using them), widgets with positions, warnings, and the current revision.",
          annotations: READ,
        },
        synced(async () => reply({ revision: dashboard.revision, ...inspectDashboard(dashboard) })),
      );

    if (offer("get_document")) {
      server.registerTool(
        "get_document",
        {
          title: "Get dashboard document",
          description:
            "The full dashboard JSON document and its revision (pass it as expectedRevision to execute).",
          annotations: READ,
        },
        synced(async () => reply({ revision: dashboard.revision, document: dashboard.document })),
      );
      server.registerResource(
        "document",
        "tauler://document",
        {
          title: "Dashboard document",
          description: "The current dashboard JSON document.",
          mimeType: "application/json",
        },
        (uri) =>
          syncedRead(() => ({
            contents: [
              {
                uri: uri.href,
                mimeType: "application/json",
                text: JSON.stringify(dashboard.document, null, 2),
              },
            ],
          })),
      );
    }

    if (offer("list_widget_types"))
      server.registerTool(
        "list_widget_types",
        {
          title: "List widget types",
          description:
            "Every widget type: encoding channels, whether it needs a dataset, options as JSON Schema, default size.",
          annotations: READ,
        },
        async () => reply([...builtinWidgets.values()].map(describeWidget)),
      );

    if (offer("list_commands"))
      server.registerTool(
        "list_commands",
        {
          title: "List commands",
          description:
            "Every command `execute` accepts: type, description and payload JSON Schema. Updates take JSON Merge Patches (null removes a key).",
          annotations: READ,
        },
        async () =>
          reply(
            describeCommands(
              [...dashboard.commands.values()].filter((c) => permits(policy.commands, c.type)),
            ),
          ),
      );

    if (offer("execute"))
      server.registerTool(
        "execute",
        {
          title: "Change the dashboard",
          description:
            "Apply commands as one atomic, undoable transaction and save the file. All-or-nothing: on any error nothing changes and structured errors (code, message, JSON Pointer path) explain why. Use dryRun to validate first, and expectedRevision to avoid overwriting someone else's change.",
          inputSchema: {
            commands: z
              .array(z.object({ type: z.string().min(1), payload: z.unknown() }))
              .min(1)
              .max(100),
            dryRun: z.boolean().optional(),
            expectedRevision: z.int().min(0).optional(),
          },
          annotations: WRITE,
        },
        synced(async ({ commands, dryRun, expectedRevision }) => {
          const types = commands.map((c) => c.type);
          const details = { commands: types, ...(dryRun ? { dryRun: true } : {}) };
          const denied = types.flatMap((type, i) =>
            permits(policy.commands, type)
              ? []
              : [
                  issue(
                    "COMMAND_NOT_ALLOWED",
                    `This server's policy does not permit "${type}" commands.`,
                    `/commands/${i}/type`,
                  ),
                ],
          );
          if (denied.length > 0) return refuse("execute", details, denied);
          if (readOnly && !dryRun)
            return refuse("execute", details, [
              issue("READ_ONLY", "This server is read-only: only dryRun is allowed.", ""),
            ]);
          const result = dashboard.transaction(commands as Command[], {
            ...(dryRun ? { dryRun } : {}),
            ...(expectedRevision !== undefined ? { expectedRevision } : {}),
          });
          if (dryRun) {
            audit({ tool: "execute", ...details, ok: result.ok });
            return result.ok
              ? reply({
                  ok: true,
                  dryRun: true,
                  results: result.results,
                  warnings: result.warnings,
                  document: result.document,
                })
              : failure(result.errors);
          }
          await commit("execute", details, result.ok, result.ok ? undefined : result.errors);
          return result.ok
            ? reply({
                ok: true,
                revision: result.revision,
                results: result.results,
                warnings: result.warnings,
              })
            : failure(result.errors);
        }),
      );

    for (const [tool, label] of [
      ["undo", "Undo the last change"],
      ["redo", "Redo the last undone change"],
    ] as const) {
      if (!offer(tool)) continue;
      server.registerTool(
        tool,
        {
          title: label,
          description: `${label} and save the file. Returns ok: false when there is nothing to ${tool}.`,
          annotations: WRITE,
        },
        synced(async () => {
          if (readOnly)
            return refuse(tool, {}, [issue("READ_ONLY", "This server is read-only.", "")]);
          if (!stepPermitted(tool === "undo" ? undoSteps.at(-1) : redoSteps.at(-1)))
            return refuse(tool, {}, [
              issue(
                "COMMAND_NOT_ALLOWED",
                `The change to ${tool} was made outside this server or uses command types its policy does not permit.`,
                "",
              ),
            ]);
          const ok = tool === "undo" ? dashboard.undo() : dashboard.redo();
          await commit(tool, {}, ok);
          return reply({ ok, revision: dashboard.revision });
        }),
      );
    }

    if (data && offer("preview_dataset"))
      server.registerTool(
        "preview_dataset",
        {
          title: "Preview a dataset",
          description: `Run a dataset through the gateway (read-only, row and time limited) and return its fields and first rows (default 50, max ${MAX_PREVIEW_ROWS}). Pass variables to see the result as a slicer would filter it.`,
          inputSchema: {
            datasetId: z.string().min(1),
            variables: z.record(z.string(), z.json()).optional(),
            limit: z.int().min(1).max(MAX_PREVIEW_ROWS).optional(),
          },
          annotations: { readOnlyHint: true, openWorldHint: true },
        },
        synced(async ({ datasetId, variables, limit }) => {
          const result = await previewDataset(data.provider, dashboard.document, datasetId, {
            ...(variables ? { variables } : {}),
            ...(limit ? { limit } : {}),
          });
          return result.ok ? reply(result) : failure(result.errors);
        }),
      );
    if (data && offer("describe_source"))
      server.registerTool(
        "describe_source",
        {
          title: "Describe a source",
          description:
            "List what a source contains (tables, collections, fields) with a starter query for each, via the gateway.",
          inputSchema: { sourceId: z.string().min(1) },
          annotations: { readOnlyHint: true, openWorldHint: true },
        },
        synced(async ({ sourceId }) => {
          const result = await data.provider.describeSource(dashboard.document, sourceId, {
            signal: AbortSignal.timeout(30_000),
          });
          return result.ok ? reply(result.description) : failure(result.errors);
        }),
      );

    for (const [name, schema] of Object.entries(SCHEMAS))
      server.registerResource(
        `schema-${name}`,
        `tauler://schema/${name}`,
        {
          title: `JSON Schema: ${name}`,
          description: `The same as \`tauler schema ${name}\`.`,
          mimeType: "application/json",
        },
        (uri) => ({
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify(schema(), null, 2),
            },
          ],
        }),
      );

    registerPrompts(server, {
      canChange: offer("execute") && !readOnly,
      canDryRun: offer("execute"),
      canPreview: data !== undefined && offer("preview_dataset"),
      canDescribe: data !== undefined && offer("describe_source"),
    });
    return server;
  };
}

/** Authoring workflows for clients that surface MCP prompts; data and dry-run steps only when offered. */
function registerPrompts(
  server: McpServer,
  can: { canChange: boolean; canDryRun: boolean; canPreview: boolean; canDescribe: boolean },
) {
  const steps = (lines: (string | false)[]) =>
    lines
      .filter((l): l is string => l !== false)
      .map((l, i) => `${i + 1}. ${l}`)
      .join("\n");
  const text = (value: string) => ({
    messages: [{ role: "user" as const, content: { type: "text" as const, text: value } }],
  });

  if (can.canChange)
    server.registerPrompt(
      "build_dashboard",
      {
        title: "Build a dashboard",
        description: "Build or extend the dashboard towards a goal, in small validated steps.",
        argsSchema: {
          goal: z.string().min(1).describe("What the dashboard should show or answer."),
        },
      },
      ({ goal }) =>
        text(
          `Build or extend the Tauler dashboard served here so that it meets this goal:\n\n${goal}\n\nWork in small, checked steps:\n${steps(
            [
              "Call inspect_document to see pages, variables, sources, datasets and widgets, and note the revision.",
              can.canDescribe &&
                "Call describe_source on the sources you need to learn their tables or collections and fields.",
              can.canPreview &&
                "Call preview_dataset to confirm the fields and values a widget will use before adding it.",
              "Read list_commands and list_widget_types (or the tauler://schema/* resources) for exact payloads.",
              "Send each change to execute with dryRun: true first, and fix any errors it reports (code and JSON Pointer path).",
              "Apply it with execute and expectedRevision set to the last revision you saw. On REVISION_CONFLICT, inspect again: someone else changed the file.",
              "Finish with inspect_document and resolve its warnings.",
            ],
          )}\n\nNever put credentials, hosts or connection strings in the document: sources name a connectionRef that the gateway resolves.`,
        ),
    );

  server.registerPrompt(
    "review_dashboard",
    {
      title: "Review the dashboard",
      description: "Find problems in the dashboard and propose fixes without applying them.",
    },
    () =>
      text(
        `Review the Tauler dashboard served here and report problems, most important first:\n${steps(
          [
            "Call inspect_document and explain each warning: which widget, dataset or variable it concerns and why it matters.",
            "Check that every dataset is used, every widget has the data its encoding needs, and no widget is too small to read.",
            can.canPreview &&
              "Call preview_dataset for the datasets widgets use; flag errors, empty results and fields with unexpected types.",
            "Check titles, number formats and colours for clarity and consistency.",
            can.canDryRun
              ? "For each problem, propose the commands that fix it and validate them with execute and dryRun: true. Do not apply them unless asked."
              : "For each problem, describe the change that would fix it.",
          ],
        )}`,
      ),
  );
}

/** One MCP server over one document (stdio or tests). */
export async function createTaulerMcpServer(options: McpOptions): Promise<McpServer> {
  return (await createMcpServerFactory(options))({});
}

/** Serve over stdio until the client disconnects. */
export async function serveStdio(options: McpOptions): Promise<void> {
  const server = await createTaulerMcpServer(options);
  await server.connect(new StdioServerTransport());
}
