import { createHash } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  createDashboard,
  type Dashboard,
  type DashboardDocument,
  type DashboardOptions,
  issue,
  openDashboard,
  type Result,
} from "@tauler/core";

/** sha256 of a document file's text: the optimistic-concurrency token for file-based edits. */
export const hashText = (text: string) => createHash("sha256").update(text).digest("hex");

/** How documents are written: stable, diff-friendly JSON. */
export const documentText = (doc: DashboardDocument) => `${JSON.stringify(doc, null, 2)}\n`;

export interface LoadedDocument {
  dashboard: Dashboard;
  /** Hash of the file as read. */
  hash: string;
}

/** Read and validate a document file. Never throws: I/O and parse problems become issues. */
export async function loadDocument(
  path: string,
  options: DashboardOptions = {},
): Promise<Result<LoadedDocument>> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    const code =
      (error as NodeJS.ErrnoException).code === "ENOENT" ? "FILE_NOT_FOUND" : "READ_ERROR";
    return {
      ok: false,
      errors: [issue(code, `Cannot read ${path}: ${(error as Error).message}`, "")],
    };
  }
  const opened = openDashboard(text, options);
  if (!opened.ok) return opened;
  return {
    ok: true,
    value: { dashboard: opened.value, hash: hashText(text) },
    warnings: opened.warnings,
  };
}

/** Write an empty dashboard titled after the file, unless the file exists. */
export async function createDocument(path: string): Promise<void> {
  const title = basename(path).replace(/\.json$/i, "") || "Dashboard";
  const { document } = createDashboard({ title: title.slice(0, 200) });
  await writeFile(path, documentText(document), { encoding: "utf8", flag: "wx" }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    },
  );
}

/** Write atomically (temp file + rename), so a crash never leaves a half-written document. */
export async function saveDocument(path: string, doc: DashboardDocument): Promise<string> {
  const text = documentText(doc);
  const temp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
  await writeFile(temp, text, "utf8");
  await rename(temp, path);
  return hashText(text);
}
