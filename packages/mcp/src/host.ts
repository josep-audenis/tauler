import { appendFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import {
  type AgentPolicy,
  type AgentSession,
  type AgentSessionOptions,
  type AuditEntry,
  openAgentSession,
  parsePolicy,
} from "@tauler/agent";
import { issue, openDashboard, type TaulerIssue } from "@tauler/core";
import type { DatasetProvider } from "@tauler/data";
import { hashText, loadDocument, saveDocument } from "./document.js";

export interface DocumentSessionOptions {
  /** The dashboard document file the session reads and edits. */
  path: string;
  /** Refuse every change; `execute` only accepts dry runs. */
  readOnly?: boolean;
  policy?: AgentPolicy | undefined;
  /** Dataset access for previews and source discovery (a gateway). */
  provider?: Required<DatasetProvider> | undefined;
  /** The connections a new source may name (`provider.listConnections` of `connectData`). */
  connections?: AgentSessionOptions["connections"];
  /** Draws the dashboard for `view_dashboard` (`createPictures` of `@tauler/picture`). */
  picture?: AgentSessionOptions["picture"];
  /** Receives one entry per change attempt. Default: a JSON line on stderr. */
  audit?: (entry: AuditEntry) => void;
}

/**
 * An agent session over a document file. Before each call the file is re-read: an edit made by
 * someone else comes in as one undoable `replace`, so the revision moves and a client still
 * holding the old one gets REVISION_CONFLICT instead of overwriting it. Changes are saved
 * atomically.
 */
export async function openDocumentSession(options: DocumentSessionOptions): Promise<AgentSession> {
  const loaded = await loadDocument(options.path);
  if (!loaded.ok) throw new Error(loaded.errors.map((e) => e.message).join("\n"));
  const dashboard = loaded.value.dashboard;
  let hash = loaded.value.hash;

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

  return openAgentSession(dashboard, {
    ...(options.readOnly ? { readOnly: true } : {}),
    policy: options.policy,
    provider: options.provider,
    connections: options.connections,
    picture: options.picture,
    audit: options.audit ?? ((entry) => process.stderr.write(`${JSON.stringify(entry)}\n`)),
    beforeCall: sync,
    save: async (document) => {
      hash = await saveDocument(options.path, document);
    },
  });
}

/** Appends audit entries as JSON lines to a file (created owner-only). Synchronous: in order. */
export function auditToFile(path: string): (entry: AuditEntry) => void {
  return (entry) => appendFileSync(path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
}

/** Read and check a policy file (see `AgentPolicySchema`). */
export async function loadPolicy(path: string): Promise<AgentPolicy> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read policy ${path}: ${(error as Error).message}`);
  }
  return parsePolicy(raw);
}
