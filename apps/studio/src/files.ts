/**
 * Imported data files live in IndexedDB, keyed by a connection ref ("file:sales.csv"). Documents
 * only hold the ref, so they stay small and portable: another environment maps the same ref to its
 * own file or database. localStorage would cap files at a few MB.
 */
const DB = "tauler-studio";
const STORE = "files";

export interface StoredFile {
  ref: string;
  name: string;
  kind: "csv" | "json";
  text: string;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "ref" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function tx<T>(
  mode: IDBTransactionMode,
  body: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = body(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const files = {
  get: (ref: string) => tx<StoredFile | undefined>("readonly", (s) => s.get(ref)),
  put: (file: StoredFile) => tx("readwrite", (s) => s.put(file)),
  keys: () => tx<IDBValidKey[]>("readonly", (s) => s.getAllKeys()),
};

/** Connection config for a stored file, in the shape the csv/json adapters expect. */
export async function resolveFile(ref: string | undefined): Promise<unknown> {
  if (!ref?.startsWith("file:"))
    throw new Error(`Unknown connection "${ref ?? ""}". Import the file again.`);
  const file = await files.get(ref);
  if (!file) throw new Error(`File for "${ref}" is not in this browser. Import it again.`);
  return file.kind === "csv" ? { text: file.text } : { data: JSON.parse(file.text) };
}
