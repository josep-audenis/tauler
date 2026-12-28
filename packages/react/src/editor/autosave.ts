import type { CommandResult, Dashboard, DashboardDocument } from "@tauler/core";

export type AutosaveState =
  /** `dirty`: changes wait for the delay. `saving`: `save` is running. */
  { status: "saved" | "dirty" | "saving" } | { status: "error"; error: unknown };

export interface AutosaveOptions<Version> {
  /**
   * Store the document, which was last stored or loaded as `version`, and resolve to its new
   * version. Reject when it could not be stored, for instance because someone else changed it.
   */
  save: (document: DashboardDocument, version: Version) => Promise<Version>;
  /** Version of the document the dashboard was opened with. */
  version: Version;
  /** How long to wait after the last change. Default: 1000 ms. */
  delayMs?: number;
}

export interface Autosave<Version> {
  readonly state: AutosaveState;
  /** Version last stored or loaded. */
  readonly version: Version;
  /** Called on every change of `state`. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
  /** Save now what is not saved yet, also after an error. Resolves to the state it ends in. */
  flush(): Promise<AutosaveState>;
  /** Show another version of the document, such as a restored one, without saving it again. */
  load(document: unknown, version: Version): CommandResult;
  /** Stop watching. Changes still waiting are not saved: `flush` first. */
  stop(): void;
}

/**
 * Saves a dashboard after it changes, one save at a time, each on top of the version before. After
 * an error it tries again on the next change or `flush`.
 */
export function createAutosave<Version>(
  dashboard: Dashboard,
  { save, version, delayMs = 1000 }: AutosaveOptions<Version>,
): Autosave<Version> {
  let state: AutosaveState = { status: "saved" };
  let saved = dashboard.document;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let loads = 0;
  const listeners = new Set<() => void>();
  const set = (next: AutosaveState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  async function run() {
    const { document } = dashboard;
    const load = loads;
    set({ status: "saving" });
    try {
      const next = await save(document, version);
      // Unless another version was loaded meanwhile, which this one is not.
      if (load === loads) {
        version = next;
        saved = document;
      }
      if (dashboard.document === saved) set({ status: "saved" });
      else changed();
    } catch (error) {
      if (load === loads) set({ status: "error", error });
    }
  }

  function start() {
    clearTimeout(timer);
    running ??= run().finally(() => {
      running = undefined;
    });
    return running;
  }

  function changed() {
    clearTimeout(timer);
    set({ status: "dirty" });
    timer = setTimeout(() => void start(), delayMs);
  }

  const unsubscribe = dashboard.subscribe(() => {
    // A running save looks for later changes when it ends.
    if (!running) changed();
  });

  return {
    get state() {
      return state;
    },
    get version() {
      return version;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async flush() {
      await running;
      if (dashboard.document !== saved) await start();
      return state;
    },
    load(document, nextVersion) {
      const result = dashboard.replace(document);
      if (result.ok) {
        clearTimeout(timer);
        loads++;
        version = nextVersion;
        saved = dashboard.document;
        set({ status: "saved" });
      }
      return result;
    },
    stop() {
      clearTimeout(timer);
      unsubscribe();
    },
  };
}
