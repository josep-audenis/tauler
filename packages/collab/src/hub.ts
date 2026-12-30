import { type Dashboard, type DashboardDocument, issue, type TaulerIssue } from "@tauler/core";
import { applyChange, type Change } from "./change.js";
import { ClientMessageSchema, type HubMessage, read } from "./messages.js";

export interface HubOptions {
  limits?: {
    /** Characters of one message. Default 1 000 000. */
    messageSize?: number;
    /** Characters of the changes kept to catch clients up; older ones give way. Default 5 000 000. */
    logSize?: number;
  };
}

export interface JoinOptions {
  /** Whether this client may make a change to the document. Default: any. */
  authorize?: (change: Change, document: DashboardDocument) => boolean;
}

/** One connection to the hub. */
export interface HubClient {
  readonly clientID: number;
  /** A message from this client. Never throws for what it holds. */
  receive(text: string): void;
  /** The connection closed. */
  leave(): void;
}

export interface Hub {
  /** A client connected, or connected again: `send` gets its messages, the document first. */
  join(send: (text: string) => void, options?: JoinOptions): HubClient;
}

/**
 * Lets several people edit `dashboard` at once: puts their changes in one order, makes them and
 * tells everyone. What the server does to `dashboard` itself reaches them too. Keep one hub per
 * document, in one process; store the document with `dashboard.subscribe`.
 */
export function createHub(dashboard: Dashboard, options: HubOptions = {}): Hub {
  const { messageSize = 1_000_000, logSize = 5_000_000 } = options.limits ?? {};
  interface Client {
    send(text: string): void;
    presence?: string;
  }
  const clients = new Map<number, Client>();
  let nextClient = 1;

  // Versions start at the clock, so the client of an earlier hub is behind this one's log and gets
  // the document, never changes that count from another past.
  let version = Date.now();
  /** The last changes, as JSON, up to `version`. */
  const log: string[] = [];
  let logged = 0;

  function send(clientID: number, text: string) {
    try {
      clients.get(clientID)?.send(text);
    } catch {
      // A broken connection must not keep a change from the others.
      leave(clientID);
    }
  }
  const reply = (clientID: number, message: HubMessage) => send(clientID, JSON.stringify(message));
  function broadcast(text: string, except?: number) {
    for (const id of [...clients.keys()]) if (id !== except) send(id, text);
  }
  const changesText = (from: number, changes: string[]) =>
    `{"type":"changes","version":${from},"changes":[${changes.join(",")}]}`;

  function leave(clientID: number) {
    if (!clients.delete(clientID)) return;
    broadcast(JSON.stringify({ type: "left", clientID } satisfies HubMessage));
  }

  /** The dashboard's revision everyone knows of, and the client's change being made. */
  let revision = dashboard.revision;
  let making: Change | null = null;
  function publish(now: number, document: DashboardDocument, change: Change) {
    if (now <= revision) return;
    // Another listener changed the document before this one was told: only the whole is exact.
    const text = JSON.stringify(now === revision + 1 ? change : { document });
    revision = now;
    log.push(text);
    logged += text.length;
    while (logged > logSize) logged -= log.shift()?.length ?? 0;
    broadcast(changesText(version++, [text]));
  }
  dashboard.subscribe((event) => {
    const change =
      making ??
      (event.commands.length > 0 ? { commands: event.commands } : { document: event.document });
    making = null;
    publish(event.revision, event.document, change);
  });

  /** Make a client's change; the problems when it cannot be made. */
  function make(change: Change, authorize: JoinOptions["authorize"]): TaulerIssue[] {
    const before = dashboard.revision;
    try {
      if (authorize && !authorize(change, dashboard.document))
        return [issue("FORBIDDEN", "You may not make this change.", "")];
      making = change;
      const result = applyChange(dashboard, change);
      return result.ok ? [] : result.errors;
    } catch (error) {
      if (dashboard.revision !== before) {
        // The change is made; a listener of the app failed, before or after this hub's.
        publish(dashboard.revision, dashboard.document, change);
        throw error;
      }
      return [
        issue("INVALID_MESSAGE", `The change cannot be made: ${(error as Error).message}`, ""),
      ];
    } finally {
      making = null;
    }
  }

  return {
    join(sendText, { authorize } = {}) {
      const clientID = nextClient++;
      const snapshot = () =>
        reply(clientID, { type: "snapshot", clientID, version, document: dashboard.document });
      const refuse = (errors: TaulerIssue[]) =>
        reply(clientID, { type: "refused", version, errors });

      const client: Client = { send: sendText };
      clients.set(clientID, client);
      snapshot();
      for (const other of [...clients.values()]) if (other.presence) send(clientID, other.presence);

      return {
        clientID,
        leave: () => leave(clientID),
        receive(text) {
          if (!clients.has(clientID)) return;
          if (text.length > messageSize)
            return refuse([
              issue("MESSAGE_TOO_LARGE", `The change is over ${messageSize} characters.`, ""),
            ]);
          const message = read(ClientMessageSchema, text);
          if (!message) return refuse([issue("INVALID_MESSAGE", "Not a message of a client.", "")]);
          if (message.type === "presence") {
            const presence: HubMessage = { ...message, clientID };
            client.presence = JSON.stringify(presence);
            broadcast(client.presence, clientID);
          } else if (message.type === "catchup") {
            const behind = version - message.version;
            if (behind < 0 || behind > log.length) snapshot();
            else send(clientID, changesText(message.version, log.slice(log.length - behind)));
          } else if (message.version !== version)
            refuse([
              issue("REVISION_CONFLICT", "Others changed the dashboard first.", "", { version }),
            ]);
          else {
            const errors = make(message.change, authorize);
            if (errors.length > 0) refuse(errors);
          }
        },
      };
    },
  };
}
