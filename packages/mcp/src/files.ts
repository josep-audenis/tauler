import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type ConnectionList,
  createDataEngine,
  csvAdapter,
  type HttpProvider,
  JSON_MAX_BYTES,
  jsonAdapter,
} from "@tauler/data";

/**
 * The CSV and JSON files directly in a folder as connections named `file:<name>`, as Studio names
 * the files it imports, so a dashboard moves between the two. Files are listed and read when
 * asked for: new and edited ones count. A ref only ever matches a listed name, so it cannot leave
 * the folder; subfolders and symbolic links are left out.
 */
export function fileProvider(folder: string): HttpProvider {
  const list = async () =>
    (await readdir(folder, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && /\.(csv|json)$/i.test(entry.name))
      .map(({ name }) => ({
        ref: `file:${name}`,
        adapter: name.toLowerCase().endsWith(".csv") ? "csv" : "json",
        name,
      }));

  async function config(ref: string | undefined) {
    const file = (await list()).find((f) => f.ref === ref);
    if (!file)
      throw new Error(`No connection "${ref ?? ""}". list_connections names those there are.`);
    const path = join(folder, file.name);
    if ((await stat(path)).size > JSON_MAX_BYTES)
      throw new Error(`${file.name} is over the limit of ${JSON_MAX_BYTES} bytes.`);
    const text = await readFile(path, "utf8");
    return file.adapter === "csv"
      ? { text }
      : { data: JSON.parse(text.replace(/^\uFEFF/, "")) as unknown };
  }

  // An engine keeps its connections, and so a file's text: one per call reads it as it is now.
  const engine = () =>
    createDataEngine({ adapters: [csvAdapter, jsonAdapter], connections: config });
  return {
    runDataset: (document, id, options) => engine().runDataset(document, id, options),
    describeSource: (document, id, options) => engine().describeSource(document, id, options),
    listConnections: async (): Promise<ConnectionList> => ({
      ok: true,
      connections: (await list()).map(({ ref, adapter }) => ({ ref, adapter })),
    }),
  };
}
