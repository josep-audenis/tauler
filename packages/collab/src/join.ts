import {
  type ChangeEvent,
  ColorSchema,
  type Command,
  type Dashboard,
  type DashboardDocument,
  type DashboardOptions,
  type ExecuteOptions,
  fromZodError,
  generateId,
  HISTORY_LIMIT,
  issue,
  openDashboard,
  type Result,
  type TaulerIssue,
} from "@tauler/core";
import { applyChange, applyTo, type Change, editsBetween, equal } from "./change.js";
import { type ClientMessage, HubMessageSchema, type Peer, read } from "./messages.js";

export interface JoinDashboardOptions extends Pick<DashboardOptions, "widgets" | "commands"> {
  /** Sends a message to the hub. While the connection is down, it may do nothing. */
  send(text: string): void;
  /** Who this is to the others: a name (its first 100 characters) and a hex colour. */
  name: string;
  color: string;
  /** A change of this person was taken back, or an undo not made: why. */
  onRejected?(errors: TaulerIssue[]): void;
  /** This client cannot follow the hub any more: later changes stay here. */
  onStopped?(errors: TaulerIssue[]): void;
}

/**
 * A dashboard others edit too. Changes show at once and go to the hub, which may take one back.
 * Undo and redo touch only this person's changes, and leave alone what others changed since.
 */
export interface SharedDashboard extends Dashboard {
  /** A message from the hub. After a new connection, its first message brings this up to date. */
  receive(text: string): void;
  /** The other people here. A new array whenever it changes. */
  readonly peers: readonly Peer[];
  subscribePeers(listener: () => void): () => void;
  /** Tell the others which widget this person has selected. */
  select(widgetId: string | null): void;
  /** Stop: nothing more is sent or received, and later changes stay here. */
  leave(): void;
}

/** One change of this person, for undo. */
interface Step {
  before: DashboardDocument;
  after: DashboardDocument;
  change: Change;
}

/** Where each command that may leave out the id of what it adds takes it. */
const NEW_ID: Record<string, string> = {
  "widget.add": "id",
  "widget.duplicate": "newId",
  "page.add": "id",
};

/** The commands with every id they made written in, so they make the same ones everywhere. */
const withIds = (commands: Command[], results: unknown[]): Command[] =>
  commands.map((command, i) => {
    const key = NEW_ID[command.type];
    const { id } = (results[i] ?? {}) as { id?: string };
    if (!key || !id) return command;
    return { ...command, payload: { ...(command.payload as object), [key]: id } };
  });

/** Follow a hub from its first message, the document. */
export function joinDashboard(
  firstMessage: string,
  options: JoinDashboardOptions,
): Result<SharedDashboard> {
  const color = ColorSchema.safeParse(options.color);
  if (!color.success) return { ok: false, errors: fromZodError(color.error, "/color") };
  const first = read(HubMessageSchema, firstMessage);
  if (first?.type !== "snapshot")
    return {
      ok: false,
      errors: [issue("INVALID_MESSAGE", "Expected the hub's first message, the document.", "")],
    };
  const engine: DashboardOptions = {
    ...(options.widgets ? { widgets: options.widgets } : {}),
    ...(options.commands ? { commands: [...options.commands] } : {}),
  };
  let clientID = first.clientID;
  const opened = openDashboard(first.document, {
    ...engine,
    // Two people adding a chart at once must not pick the same id.
    newId: (base, taken) => generateId(`${base.slice(0, 40)}-${clientID}`, taken),
  });
  if (!opened.ok) return opened;

  /** What this person sees: the hub's document with `pending` on top. */
  const view = opened.value;
  let confirmed = view.document;
  let version = first.version;
  /** This person's changes the hub has not confirmed, oldest first. */
  let pending: Change[] = [];
  /** The one sent, until the hub answers. shortcut: one per round trip, batch if long queues drag. */
  let inFlight: Change | null = null;
  /** The highest version heard of on this connection, and the one a catch-up was asked from. */
  let latest = version;
  let asked: number | null = null;
  let stopped = false;

  const undoSteps: Step[] = [];
  const redoSteps: Step[] = [];
  const listeners = new Set<(event: ChangeEvent) => void>();
  function emit(origin: ChangeEvent["origin"], commands: Command[] = []) {
    const { document, revision } = view;
    for (const listener of [...listeners]) listener({ document, revision, origin, commands });
  }

  const people = new Map<number, Peer>();
  let peers: readonly Peer[] = [];
  const peerListeners = new Set<() => void>();
  function peersChanged() {
    peers = [...people.values()];
    for (const listener of [...peerListeners]) listener();
  }

  const send = (message: ClientMessage) => options.send(JSON.stringify(message));
  let selected: string | null = null;
  const sendPresence = () =>
    send({
      type: "presence",
      name: options.name.slice(0, 100),
      color: options.color,
      selected,
    });

  /** Ask for what is missing, or send the next change. */
  function proceed() {
    if (stopped) return;
    if (version < latest) {
      if (asked === version) return;
      asked = version;
      send({ type: "catchup", version });
    } else if (!inFlight && pending[0]) {
      inFlight = pending[0];
      send({ type: "change", version, change: inFlight });
    }
  }

  /** The change is not going to happen: nor its undo. */
  function forget(change: Change) {
    for (const steps of [undoSteps, redoSteps]) {
      const at = steps.findIndex((step) => step.change === change);
      if (at >= 0) steps.splice(at, 1);
    }
  }

  /** Put this person's changes on top of the hub's document again. */
  function rebase() {
    let document = confirmed;
    const errors: TaulerIssue[] = [];
    pending = pending.filter((change) => {
      const result = applyTo(document, change, engine);
      if (result.ok) document = result.document;
      else {
        errors.push(...result.errors);
        forget(change);
      }
      return result.ok;
    });
    if (!equal(document, view.document)) {
      view.replace(document);
      emit("replace");
    }
    if (errors.length > 0) options.onRejected?.(errors);
  }

  /** A change was made here: remember it and send it. */
  function made(
    change: Change,
    before: DashboardDocument,
    steps: Step[],
    origin: ChangeEvent["origin"],
    commands?: Command[],
  ) {
    // As the hub gives it back, and out of reach of whoever holds the payload.
    const sent = JSON.parse(JSON.stringify(change)) as Change;
    steps.push({ before, after: view.document, change: sent });
    if (steps.length > HISTORY_LIMIT) steps.shift();
    if (!stopped) pending.push(sent);
    emit(origin, commands);
    proceed();
  }

  function transaction(commands: Command[], opts: ExecuteOptions = {}) {
    const before = view.document;
    const result = view.transaction(commands, opts);
    if (result.ok && !opts.dryRun) {
      redoSteps.length = 0;
      const change = { commands: withIds(commands, result.results) };
      made(change, before, undoSteps, "execute", commands);
    }
    return result;
  }

  /** Take back the last step of `from` that still shows, and make it one of `to`. */
  function travel(from: Step[], to: Step[], origin: "undo" | "redo"): boolean {
    for (let step = from.pop(); step; step = from.pop()) {
      const before = view.document;
      const edits = editsBetween(step.after, step.before, before);
      if (edits.length === 0) continue;
      const result = applyChange(view, { edits });
      if (!result.ok) {
        options.onRejected?.(result.errors);
        return false;
      }
      made({ edits }, before, to, origin);
      return true;
    }
    return false;
  }

  function stop(errors: TaulerIssue[]) {
    stopped = true;
    options.onStopped?.(errors);
  }

  function receive(text: string) {
    if (stopped) return;
    const message = read(HubMessageSchema, text);
    if (!message) return;
    if (message.type === "presence") {
      const { type: _type, ...peer } = message;
      people.set(peer.clientID, peer);
      return peersChanged();
    }
    if (message.type === "left") {
      if (people.delete(message.clientID)) peersChanged();
      return;
    }
    if (message.type === "snapshot") {
      asked = null;
      inFlight = null;
      if (message.clientID !== clientID) {
        // Connected again. The changes since tell, as this document does not, whether the change in
        // flight arrived; a hub that no longer has them answers with the document.
        clientID = message.clientID;
        latest = message.version;
        people.clear();
        peersChanged();
        sendPresence();
        send({ type: "catchup", version });
      } else {
        const document = openDashboard(message.document, engine);
        if (!document.ok) return stop(document.errors);
        confirmed = document.value.document;
        version = message.version;
        latest = Math.max(latest, version);
        rebase();
      }
    } else if (message.type === "refused") {
      const refused = inFlight;
      inFlight = null;
      latest = Math.max(latest, message.version);
      const behind = message.errors[0]?.code === "REVISION_CONFLICT";
      if (!behind && refused && pending[0] === refused) {
        pending.shift();
        forget(refused);
        rebase();
        options.onRejected?.(message.errors);
      }
    } else {
      latest = Math.max(latest, message.version + message.changes.length);
      let others = false;
      // What is already here is skipped; what is from later waits for the catch-up.
      const missing =
        message.version <= version ? message.changes.slice(version - message.version) : [];
      for (const change of missing) {
        const result = applyTo(confirmed, change, engine);
        if (!result.ok) return stop(result.errors);
        confirmed = result.document;
        version++;
        if (equal(pending[0], change)) {
          if (inFlight === pending.shift()) inFlight = null;
        } else others = true;
      }
      // With nothing pending, this person sees what the hub made of their change: an extension's
      // command may have given it another id there.
      if (others || pending.length === 0) rebase();
    }
    proceed();
  }

  sendPresence();
  return {
    ok: true,
    warnings: opened.warnings,
    value: {
      get document() {
        return view.document;
      },
      get revision() {
        return view.revision;
      },
      widgets: view.widgets,
      commands: view.commands,
      newId: view.newId,
      get canUndo() {
        return undoSteps.length > 0;
      },
      get canRedo() {
        return redoSteps.length > 0;
      },
      execute: (command, opts) => transaction([command], opts),
      transaction,
      undo: () => travel(undoSteps, redoSteps, "undo"),
      redo: () => travel(redoSteps, undoSteps, "redo"),
      replace(document, opts = {}) {
        const before = view.document;
        const result = view.replace(document, opts);
        if (result.ok && !opts.dryRun) {
          redoSteps.length = 0;
          made({ document: result.document }, before, undoSteps, "replace");
        }
        return result;
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      toJSON: () => view.document,
      receive,
      get peers() {
        return peers;
      },
      subscribePeers(listener) {
        peerListeners.add(listener);
        return () => peerListeners.delete(listener);
      },
      select(widgetId) {
        if (stopped || widgetId === selected) return;
        selected = widgetId;
        sendPresence();
      },
      leave() {
        stopped = true;
      },
    },
  };
}
