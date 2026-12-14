import { readFile } from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  builtinWidgets,
  type Command,
  type Dashboard,
  describeCommands,
  describeWidget,
  issue,
  openDashboard,
  type TaulerIssue,
} from "@tauler/core";
import { z } from "zod";
import { type DataAccess, MAX_PREVIEW_ROWS, previewDataset } from "./data.js";
import { hashText, loadDocument, saveDocument } from "./document.js";
import { inspectDashboard } from "./inspect.js";

export interface McpOptions {
  /** The dashboard document file this server reads and edits. */
  path: string;
  /** Refuse every change; `execute` only accepts dry runs. */
  readOnly?: boolean;
  /** Data access for previews and source discovery; without it those tools are not offered. */
  data?: DataAccess | undefined;
  /** Receives one entry per change attempt. Default: a JSON line on stderr. */
  audit?: (entry: Record<string, unknown>) => void;
}

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const reply = (value: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
});
const failure = (errors: TaulerIssue[]): ToolResult => ({
  ...reply({ ok: false, errors }),
  isError: true,
});

const READ = { readOnlyHint: true, openWorldHint: false } as const;

/**
 * MCP server over one dashboard file. A thin wrapper: changes are the same validated commands the
 * SDK and editor use (atomic, revision-checked, undoable); data goes through a gateway.
 */
export async function createTaulerMcpServer(options: McpOptions): Promise<McpServer> {
  const loaded = await loadDocument(options.path);
  if (!loaded.ok) throw new Error(loaded.errors.map((e) => e.message).join("\n"));
  const dashboard: Dashboard = loaded.value.dashboard;
  let hash = loaded.value.hash;
  const audit =
    options.audit ??
    ((entry: Record<string, unknown>) => process.stderr.write(`${JSON.stringify(entry)}\n`));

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

  // One tool call at a time: each sees the result of the previous one, and saves never race.
  let queue: Promise<unknown> = Promise.resolve();
  const serial =
    <A>(fn: (args: A) => Promise<ToolResult>) =>
    (args: A): Promise<ToolResult> => {
      const run = queue.then(async () => {
        const problems = await sync();
        return problems.length > 0 ? failure(problems) : fn(args);
      });
      queue = run.catch(() => undefined);
      return run;
    };

  async function commit(
    tool: string,
    details: Record<string, unknown>,
    ok: boolean,
    errors?: TaulerIssue[],
  ) {
    if (ok) hash = await saveDocument(options.path, dashboard.document);
    audit({
      time: new Date().toISOString(),
      tool,
      ...details,
      ok,
      revision: dashboard.revision,
      ...(errors ? { errors: errors.map((e) => e.code) } : {}),
    });
  }

  const server = new McpServer({ name: "tauler", version: "0.1.0" });

  server.registerTool(
    "inspect_document",
    {
      title: "Inspect dashboard",
      description:
        "Overview of the dashboard: pages, variables, sources, datasets (with the variables they use and the widgets using them), widgets with positions, warnings, and the current revision.",
      annotations: READ,
    },
    serial(async () => reply({ revision: dashboard.revision, ...inspectDashboard(dashboard) })),
  );

  server.registerTool(
    "get_document",
    {
      title: "Get dashboard document",
      description:
        "The full dashboard JSON document and its revision (pass it as expectedRevision to execute).",
      annotations: READ,
    },
    serial(async () => reply({ revision: dashboard.revision, document: dashboard.document })),
  );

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

  server.registerTool(
    "list_commands",
    {
      title: "List commands",
      description:
        "Every command `execute` accepts: type, description and payload JSON Schema. Updates take JSON Merge Patches (null removes a key).",
      annotations: READ,
    },
    async () => reply(describeCommands(dashboard.commands.values())),
  );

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
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    serial(async ({ commands, dryRun, expectedRevision }) => {
      const types = commands.map((c) => c.type);
      if (options.readOnly && !dryRun) {
        const errors = [
          issue("READ_ONLY", "This server is read-only: only dryRun is allowed.", ""),
        ];
        audit({
          time: new Date().toISOString(),
          tool: "execute",
          commands: types,
          ok: false,
          errors: ["READ_ONLY"],
        });
        return failure(errors);
      }
      const result = dashboard.transaction(commands as Command[], {
        ...(dryRun ? { dryRun } : {}),
        ...(expectedRevision !== undefined ? { expectedRevision } : {}),
      });
      if (dryRun) {
        audit({
          time: new Date().toISOString(),
          tool: "execute",
          commands: types,
          dryRun: true,
          ok: result.ok,
        });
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
      await commit(
        "execute",
        { commands: types },
        result.ok,
        result.ok ? undefined : result.errors,
      );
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
    server.registerTool(
      tool,
      {
        title: label,
        description: `${label} and save the file. Returns ok: false when there is nothing to ${tool}.`,
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      serial(async () => {
        if (options.readOnly) return failure([issue("READ_ONLY", "This server is read-only.", "")]);
        const ok = tool === "undo" ? dashboard.undo() : dashboard.redo();
        await commit(tool, {}, ok);
        return reply({ ok, revision: dashboard.revision });
      }),
    );
  }

  const data = options.data;
  if (data) {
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
      serial(async ({ datasetId, variables, limit }) => {
        const result = await previewDataset(data.provider, dashboard.document, datasetId, {
          ...(variables ? { variables } : {}),
          ...(limit ? { limit } : {}),
        });
        return result.ok ? reply(result) : failure(result.errors);
      }),
    );
    server.registerTool(
      "describe_source",
      {
        title: "Describe a source",
        description:
          "List what a source contains (tables, collections, fields) with a starter query for each, via the gateway.",
        inputSchema: { sourceId: z.string().min(1) },
        annotations: { readOnlyHint: true, openWorldHint: true },
      },
      serial(async ({ sourceId }) => {
        const result = await data.provider.describeSource(dashboard.document, sourceId, {
          signal: AbortSignal.timeout(30_000),
        });
        return result.ok ? reply(result.description) : failure(result.errors);
      }),
    );
  }

  return server;
}

/** Serve over stdio until the client disconnects. */
export async function serveStdio(options: McpOptions): Promise<void> {
  const server = await createTaulerMcpServer(options);
  await server.connect(new StdioServerTransport());
}
