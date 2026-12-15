import { createDashboard, type Dashboard, openDashboard } from "@tauler/core";
import { createDataEngine, csvAdapter, jsonAdapter, routeProviders } from "@tauler/data";
import { DashboardEditor, friendlyId } from "@tauler/react/editor";
import "@tauler/react/styles.css";
import "@tauler/react/editor.css";
import { StrictMode, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { files, resolveFile } from "./files.js";
import { disconnected, type GatewayConnection, GatewayControl, isFileRef } from "./gateway.js";
import "./studio.css";

const STORAGE_KEY = "tauler-studio:document";
const SAVE_DELAY_MS = 300;

/** Files come from IndexedDB through the connection resolver; everything else needs a gateway. */
const local = createDataEngine({
  adapters: [csvAdapter, jsonAdapter],
  connections: resolveFile,
});

function loadInitial(): Dashboard {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored) {
    const opened = openDashboard(stored);
    if (opened.ok) return opened.value;
    console.warn("Stored dashboard is invalid; starting fresh.", opened.errors);
  }
  return createDashboard({ id: "untitled", title: "Untitled dashboard" });
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

function Studio() {
  const [dashboard] = useState(loadInitial);
  const [notice, setNotice] = useState("");
  const [gateway, setGateway] = useState<GatewayConnection | null>(null);
  const provider = useMemo(
    () =>
      routeProviders((source) =>
        !source || isFileRef(source.connectionRef) ? local : (gateway?.provider ?? disconnected),
      ),
    [gateway],
  );
  const dataInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);

  // Autosave every committed change (debounced).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = dashboard.subscribe(({ document }) => {
      clearTimeout(timer);
      timer = setTimeout(
        () => localStorage.setItem(STORAGE_KEY, JSON.stringify(document)),
        SAVE_DELAY_MS,
      );
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [dashboard]);

  /** Store the file, then add source + dataset in one undoable transaction. */
  async function importData(name: string, text: string) {
    const kind = name.toLowerCase().endsWith(".json") ? "json" : "csv";
    const taken = new Set((await files.keys()).map(String));
    let ref = `file:${name}`;
    for (let n = 2; taken.has(ref); n++) ref = `file:${name}#${n}`;
    await files.put({ ref, name, kind, text });
    const doc = dashboard.document;
    const sourceId = friendlyId(name.replace(/\.[^.]+$/, ""), Object.keys(doc.sources));
    const addSource = {
      type: "source.add",
      payload: { id: sourceId, adapter: kind, connectionRef: ref, title: name },
    } as const;
    // Discover against a dry-run document to pick the dataset's query (JSON files may nest arrays).
    const preview = dashboard.execute(addSource, { dryRun: true });
    if (!preview.ok) return setNotice(preview.errors[0]?.message ?? "Import failed");
    const described = await local.describeSource(preview.document, sourceId);
    if (!described.ok) return setNotice(`Could not read ${name}: ${described.errors[0]?.message}`);
    const first = described.description.collections[0];
    if (!first) return setNotice(`${name} contains no table.`);
    const datasetId = friendlyId(sourceId, Object.keys(doc.datasets));
    const result = dashboard.transaction([
      addSource,
      {
        type: "dataset.add",
        payload: { id: datasetId, source: sourceId, query: first.query as never },
      },
    ]);
    setNotice(
      result.ok
        ? `Imported ${name}: ${first.rowCount ?? "?"} rows, ${first.fields.length} fields`
        : (result.errors[0]?.message ?? "Import failed"),
    );
  }

  async function onDataFile(file: File | undefined) {
    if (file) await importData(file.name, await file.text());
  }

  async function onDocFile(file: File | undefined) {
    if (!file) return;
    const result = dashboard.replace(await file.text());
    setNotice(
      result.ok
        ? `Opened ${file.name}`
        : `Cannot open ${file.name}: ${result.errors.map((e) => `${e.path} ${e.message}`).join("; ")}`,
    );
  }

  async function loadSample() {
    const text = await (await fetch(`${import.meta.env.BASE_URL}samples/sales.csv`)).text();
    await importData("sales.csv", text);
  }

  const toolbar = (
    <>
      <span className="studio-notice" role="status">
        {notice}
      </span>
      <button type="button" onClick={() => dataInput.current?.click()}>
        Import data
      </button>
      <input
        ref={dataInput}
        type="file"
        accept=".csv,.json,text/csv,application/json"
        hidden
        data-testid="import-data"
        onChange={(e) => onDataFile(e.target.files?.[0]).finally(() => (e.target.value = ""))}
      />
      <button type="button" onClick={loadSample}>
        Sample data
      </button>
      <GatewayControl
        dashboard={dashboard}
        gateway={gateway}
        onChange={(next) => {
          setGateway(next);
          setNotice(next ? `Connected to ${next.url}` : "Disconnected from the gateway");
        }}
        setNotice={setNotice}
      />
      <button type="button" onClick={() => docInput.current?.click()}>
        Open
      </button>
      <input
        ref={docInput}
        type="file"
        accept=".json,application/json"
        hidden
        data-testid="open-document"
        onChange={(e) => onDocFile(e.target.files?.[0]).finally(() => (e.target.value = ""))}
      />
      <button
        type="button"
        onClick={() =>
          download(
            `${dashboard.document.id}.json`,
            `${JSON.stringify(dashboard.toJSON(), null, 2)}\n`,
          )
        }
      >
        Export
      </button>
      <button
        type="button"
        onClick={() => {
          if (
            !confirm(
              "Start a new, empty dashboard? Unexported changes are lost (undo still works).",
            )
          )
            return;
          const result = dashboard.replace(
            createDashboard({ id: "untitled", title: "Untitled dashboard" }).document,
          );
          setNotice(result.ok ? "New dashboard" : "Could not reset");
        }}
      >
        New
      </button>
    </>
  );

  return (
    <DashboardEditor
      dashboard={dashboard}
      provider={provider}
      toolbar={toolbar}
      brand={<strong className="studio-brand">Tauler</strong>}
    />
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");
createRoot(root).render(
  <StrictMode>
    <Studio />
  </StrictMode>,
);
