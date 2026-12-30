import {
  type BuiltinCommand,
  builtinCommands,
  type Command,
  type CommandDefinition,
  generateId,
} from "./commands.js";
import { CommandError, fromZodError, issue, type Result, type TaulerIssue } from "./issues.js";
import { type DashboardDocument, DashboardDocumentSchema, SCHEMA_VERSION } from "./schema.js";
import { parseDashboard, validateReferences } from "./validate.js";
import { builtinWidgets, type WidgetRegistry } from "./widgets.js";

/** Undo depth. Snapshots share nothing mutable (documents are frozen), so this bounds memory only. */
export const HISTORY_LIMIT = 200;

export interface DashboardOptions {
  widgets?: WidgetRegistry;
  /** Extra commands from extensions; same names as built-ins replace them. */
  commands?: Iterable<CommandDefinition>;
  /**
   * Ids for what is added without one. Default `generateId`; must be deterministic. A dashboard
   * several people edit at once (@tauler/collab) gives each of them ids of their own.
   */
  newId?: (base: string, taken: Iterable<string>) => string;
}

export interface ExecuteOptions {
  /** Reject with REVISION_CONFLICT unless the dashboard is at this revision (optimistic concurrency). */
  expectedRevision?: number;
  /** Validate and compute the result without committing it (preview-then-apply). */
  dryRun?: boolean;
}

export type CommandResult =
  | {
      ok: true;
      document: DashboardDocument;
      revision: number;
      results: unknown[];
      warnings: TaulerIssue[];
    }
  | { ok: false; errors: TaulerIssue[] };

export interface ChangeEvent {
  document: DashboardDocument;
  revision: number;
  origin: "execute" | "undo" | "redo" | "replace";
  commands: Command[];
}

export interface Dashboard {
  readonly document: DashboardDocument;
  /** Increments on every committed change, including undo/redo. */
  readonly revision: number;
  readonly widgets: WidgetRegistry;
  readonly commands: ReadonlyMap<string, CommandDefinition>;
  /** An id not in `taken`, as commands make them: for code that needs the id before it adds. */
  readonly newId: (base: string, taken: Iterable<string>) => string;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  execute(command: BuiltinCommand | Command, options?: ExecuteOptions): CommandResult;
  /** All-or-nothing: references are validated once, after the last command. */
  transaction(commands: (BuiltinCommand | Command)[], options?: ExecuteOptions): CommandResult;
  undo(): boolean;
  redo(): boolean;
  /** Swap in another valid document (e.g. an import) as one undoable step. */
  replace(document: unknown, options?: ExecuteOptions): CommandResult;
  subscribe(listener: (event: ChangeEvent) => void): () => void;
  toJSON(): DashboardDocument;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** Create an empty dashboard. */
export function createDashboard(
  init: { id?: string; title?: string; description?: string } = {},
  options: DashboardOptions = {},
): Dashboard {
  const doc = DashboardDocumentSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    id: init.id ?? "dashboard",
    metadata: {
      title: init.title ?? "Untitled dashboard",
      ...(init.description ? { description: init.description } : {}),
    },
  });
  return engine(doc, options);
}

/** Open an existing (untrusted) document: migrate, validate, then wrap in an engine. */
export function openDashboard(input: unknown, options: DashboardOptions = {}): Result<Dashboard> {
  const parsed = parseDashboard(input, options.widgets ? { widgets: options.widgets } : {});
  if (!parsed.ok) return parsed;
  return { ok: true, value: engine(parsed.value, options), warnings: parsed.warnings };
}

function engine(initial: DashboardDocument, options: DashboardOptions): Dashboard {
  const widgets = options.widgets ?? builtinWidgets;
  const newId = options.newId ?? generateId;
  const commands = new Map<string, CommandDefinition>(Object.entries(builtinCommands));
  for (const def of options.commands ?? []) commands.set(def.type, def);

  let current = deepFreeze(initial);
  let revision = 0;
  const past: DashboardDocument[] = [];
  const future: DashboardDocument[] = [];
  const listeners = new Set<(event: ChangeEvent) => void>();

  function commit(next: DashboardDocument, origin: ChangeEvent["origin"], cmds: Command[]) {
    current = next;
    revision++;
    const event: ChangeEvent = { document: current, revision, origin, commands: cmds };
    for (const listener of [...listeners]) listener(event);
  }

  function record(next: DashboardDocument, origin: ChangeEvent["origin"], cmds: Command[]) {
    past.push(current);
    if (past.length > HISTORY_LIMIT) past.shift();
    future.length = 0;
    commit(next, origin, cmds);
  }

  function revisionConflict(opts: ExecuteOptions): TaulerIssue[] | undefined {
    if (opts.expectedRevision === undefined || opts.expectedRevision === revision) return undefined;
    return [
      issue(
        "REVISION_CONFLICT",
        `Expected revision ${opts.expectedRevision} but dashboard is at ${revision}. Re-read and retry.`,
        "",
        { revision },
      ),
    ];
  }

  /** Validate the draft and, unless dry-running, commit it as one undo step. */
  function finish(
    draft: unknown,
    cmds: Command[],
    results: unknown[],
    opts: ExecuteOptions,
  ): CommandResult {
    const parsed = DashboardDocumentSchema.safeParse(draft);
    if (!parsed.success) return { ok: false, errors: fromZodError(parsed.error) };
    const issues = validateReferences(parsed.data, widgets);
    const errors = issues.filter((i) => i.severity === "error");
    if (errors.length > 0) return { ok: false, errors };
    const next = deepFreeze(parsed.data);
    if (!opts.dryRun) record(next, cmds.length > 0 ? "execute" : "replace", cmds);
    return { ok: true, document: next, revision, results, warnings: issues };
  }

  function transaction(cmds: Command[], opts: ExecuteOptions = {}): CommandResult {
    const conflict = revisionConflict(opts);
    if (conflict) return { ok: false, errors: conflict };
    if (cmds.length === 0)
      return {
        ok: false,
        errors: [issue("EMPTY_TRANSACTION", "A transaction needs at least one command.", "")],
      };
    const draft = structuredClone(current) as DashboardDocument;
    const results: unknown[] = [];
    for (const [index, cmd] of cmds.entries()) {
      const prefix = cmds.length > 1 ? `/commands/${index}` : "";
      const def = commands.get(cmd.type);
      if (!def) {
        return {
          ok: false,
          errors: [
            issue("UNKNOWN_COMMAND", `Unknown command "${cmd.type}".`, `${prefix}/type`, {
              availableCommands: [...commands.keys()],
            }),
          ],
        };
      }
      const payload = def.payload.safeParse(cmd.payload ?? {});
      if (!payload.success)
        return {
          ok: false,
          errors: fromZodError(payload.error, `${prefix}/payload`, "INVALID_PAYLOAD"),
        };
      try {
        results.push(def.apply(draft, payload.data, { widgets, newId }) ?? null);
      } catch (e) {
        if (e instanceof CommandError) {
          return {
            ok: false,
            errors: e.issues.map((i) => ({
              ...i,
              details: { ...i.details, commandIndex: index, command: cmd.type },
            })),
          };
        }
        throw e;
      }
    }
    return finish(draft, cmds, results, opts);
  }

  return {
    get document() {
      return current;
    },
    get revision() {
      return revision;
    },
    widgets,
    commands,
    newId,
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
    execute: (cmd, opts) => transaction([cmd], opts),
    transaction,
    undo() {
      const previous = past.pop();
      if (!previous) return false;
      future.push(current);
      commit(previous, "undo", []);
      return true;
    },
    redo() {
      const next = future.pop();
      if (!next) return false;
      past.push(current);
      commit(next, "redo", []);
      return true;
    },
    replace(document, opts = {}) {
      const conflict = revisionConflict(opts);
      if (conflict) return { ok: false, errors: conflict };
      const parsed = parseDashboard(document, { widgets });
      if (!parsed.ok) return parsed;
      return finish(parsed.value, [], [], opts);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    toJSON: () => current,
  };
}

/** An editing session started with `beginEdit`: cancel it to get the document back. */
export interface EditSession {
  /** True when the document differs from the one the session started with. */
  readonly changed: boolean;
  /** Restore the starting document as one undoable change; nothing happens when unchanged. */
  cancel(): CommandResult;
}

/**
 * Remember the document now, for an edit mode with Cancel: `const edit = beginEdit(dashboard)`
 * when editing starts, `edit.cancel()` to throw the changes away. Undo still works across it.
 */
export function beginEdit(dashboard: Dashboard): EditSession {
  let start = dashboard.document;
  return {
    get changed() {
      return dashboard.document !== start;
    },
    cancel() {
      if (dashboard.document === start)
        return {
          ok: true,
          document: start,
          revision: dashboard.revision,
          results: [],
          warnings: [],
        };
      const result = dashboard.replace(start);
      if (result.ok) start = dashboard.document;
      return result;
    },
  };
}
