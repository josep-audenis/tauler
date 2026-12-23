import { createDashboard, type Dashboard, openDashboard } from "@tauler/core";
import { createDataEngine, csvAdapter, jsonAdapter, routeProviders } from "@tauler/data";
import { useDashboardDocument } from "@tauler/react";
import { DashboardEditor, friendlyId } from "@tauler/react/editor";
import "@tauler/react/styles.css";
import "@tauler/react/editor.css";
import { type DragEvent, StrictMode, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { docs } from "../../../docs/brand/navigation.js";
import logo from "../../../docs/brand/tauler-lockup.svg";
import logoDark from "../../../docs/brand/tauler-lockup-reversed.svg";
import { Demo } from "./DemoPage.js";
import { demoConnection } from "./demo.js";
import { files, resolveFile } from "./files.js";
import { disconnected, type GatewayConnection, GatewayControl, isFileRef } from "./gateway.js";
import { CanvasStart, EditorPanels, Icon, visualLabel } from "./StudioControls.js";
import { samples } from "./samples.js";
import "./studio.css";

const STORAGE_KEY = "tauler-studio:document";
const SAVE_DELAY_MS = 300;
const isDemo = new URLSearchParams(window.location.search).has("demo");
const site = import.meta.env.BASE_URL === "/playground/" ? "" : "https://tauler.josepaudenis.com";
if (isDemo) document.title = "Interactive demo | Tauler";

/** Studio can reopen exported demo documents alongside files from IndexedDB. */
const local = createDataEngine({
  adapters: [csvAdapter, jsonAdapter],
  connections: (ref) => demoConnection(ref) ?? resolveFile(ref),
});

function blankDashboard(): Dashboard {
  const dashboard = createDashboard({ id: "untitled", title: "Untitled dashboard" });
  const themed = dashboard.execute(
    {
      type: "theme.update",
      payload: {
        mode: "light",
        palette: ["#bf452a", "#30746b", "#de923f", "#7764a2"],
        fontFamily: "Inter, Arial, sans-serif",
        radius: 10,
      },
    },
    { dryRun: true },
  );
  if (!themed.ok) throw new Error(themed.errors[0]?.message);
  const opened = openDashboard(themed.document);
  if (!opened.ok) throw new Error(opened.errors[0]?.message);
  return opened.value;
}

function loadInitial(): Dashboard {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored) {
    const opened = openDashboard(stored);
    if (opened.ok) return opened.value;
    console.warn("Stored dashboard is invalid; starting fresh.", opened.errors);
  }
  return blankDashboard();
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

/** Visuals and fields are dragged inside the editor too; only files from outside are imports. */
const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

function Studio() {
  const [dashboard] = useState(loadInitial);
  const doc = useDashboardDocument(dashboard);
  const [panel, setPanel] = useState("Canvas");
  const [saveState, setSaveState] = useState("Local workspace");
  const [notice, setNotice] = useState("");
  const [dropping, setDropping] = useState(false);
  const [gateway, setGateway] = useState<GatewayConnection | null>(null);
  const provider = useMemo(
    () =>
      routeProviders((source) =>
        !source || isFileRef(source.connectionRef) || demoConnection(source.connectionRef)
          ? local
          : (gateway?.provider ?? disconnected),
      ),
    [gateway],
  );
  const dataInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);

  // Autosave every committed change (debounced).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    function save() {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(dashboard.document));
        setSaveState("Saved locally");
      } catch {
        setSaveState("Save failed");
        setNotice("Could not save in this browser. Export your dashboard to keep the changes.");
      }
    }
    const unsubscribe = dashboard.subscribe(() => {
      setSaveState("Saving…");
      clearTimeout(timer);
      timer = setTimeout(save, SAVE_DELAY_MS);
    });
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      clearTimeout(timer);
      unsubscribe();
    };
  }, [dashboard]);

  useEffect(() => {
    if (!notice.startsWith("Imported ") && !notice.startsWith("Opened ")) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  /**
   * Store the file, then add source + dataset in one undoable transaction. `all` adds a dataset for
   * every table in the file instead of only the first.
   */
  async function importData(name: string, text: string, all = false) {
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
    const { collections } = described.description;
    const datasetIds = Object.keys(doc.datasets);
    const result = dashboard.transaction([
      addSource,
      ...(all ? collections : [first]).map((table) => {
        const id = friendlyId(all ? table.name : sourceId, datasetIds);
        datasetIds.push(id);
        return {
          type: "dataset.add",
          payload: { id, source: sourceId, query: table.query as never },
        } as const;
      }),
    ]);
    const size = all
      ? `${collections.length} tables`
      : `${first.rowCount ?? "?"} rows, ${first.fields.length} fields`;
    setNotice(
      result.ok ? `Imported ${name}: ${size}` : (result.errors[0]?.message ?? "Import failed"),
    );
  }

  async function onDataFile(file: File | undefined) {
    if (!file) return;
    try {
      await importData(file.name, await file.text());
    } catch {
      setNotice(`Could not read ${file.name} or save it in this browser.`);
    }
  }

  function onDragOver(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setDropping(true);
  }

  function onDrop(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDropping(false);
    const [file, ...others] = e.dataTransfer.files;
    if (others.length > 0) setNotice("Drop one file at a time.");
    else if (file && !/\.(csv|json)$/i.test(file.name))
      setNotice(`Cannot import ${file.name}. Drop a CSV or JSON file.`);
    else void onDataFile(file);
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

  const loadSample = () =>
    importData("samples.json", JSON.stringify(samples), true).catch(() =>
      setNotice("Could not save the sample data in this browser."),
    );
  const pickData = () => dataInput.current?.click();
  const toolbar = (
    <>
      {dropping && (
        <div className="studio-drop">
          <Icon name="upload" />
          Drop a CSV or JSON file to import it
        </div>
      )}
      {notice && (
        <div className="studio-notice" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}>
            <Icon name="close" />
          </button>
        </div>
      )}
      <button
        type="button"
        className="studio-import"
        title="Import data"
        aria-label="Import data"
        onClick={pickData}
      >
        <Icon name="upload" />
        <span>Import data</span>
      </button>
      <input
        ref={dataInput}
        type="file"
        accept=".csv,.json,text/csv,application/json"
        hidden
        data-testid="import-data"
        onChange={(e) => onDataFile(e.target.files?.[0]).finally(() => (e.target.value = ""))}
      />
      <button
        type="button"
        className="studio-sample"
        title="Sample data"
        aria-label="Sample data"
        onClick={loadSample}
      >
        <Icon name="sample" />
        <span>Sample data</span>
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
      <button
        type="button"
        className="studio-open"
        aria-label="Open"
        title="Open dashboard"
        onClick={() => docInput.current?.click()}
      >
        <Icon name="open" />
        <span>Open</span>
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
        className="studio-new"
        title="New dashboard"
        aria-label="New"
        type="button"
        onClick={() => {
          if (
            !confirm(
              "Start a new, empty dashboard? Unexported changes are lost (undo still works).",
            )
          )
            return;
          const result = dashboard.replace(blankDashboard().document);
          setPanel("Canvas");
          setNotice(result.ok ? "New dashboard" : "Could not reset");
        }}
      >
        <Icon name="new" />
        <span>New</span>
      </button>
      <a
        className="studio-help"
        href={site + docs}
        target="_blank"
        rel="noreferrer"
        aria-label="Documentation"
        title="Documentation"
      >
        <Icon name="docs" />
      </a>
      <button
        className="studio-export studio-primary"
        title="Export dashboard"
        type="button"
        onClick={() =>
          download(
            `${dashboard.document.id}.json`,
            `${JSON.stringify(dashboard.toJSON(), null, 2)}\n`,
          )
        }
      >
        <Icon name="download" />
        Export
      </button>
      <span className="studio-save" role="status" data-failed={saveState === "Save failed"}>
        {saveState === "Saved locally" && <Icon name="check" />}
        {saveState}
      </span>
    </>
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is a shortcut; the Import data button does the same from the keyboard.
    <div
      className="studio editor-shell"
      data-panel={panel}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      // Without a related target the drag left the window or was cancelled.
      onDragLeave={(e) => !e.relatedTarget && setDropping(false)}
      onDrop={onDrop}
    >
      <EditorPanels panel={panel} setPanel={setPanel} />
      <DashboardEditor
        className="studio-editor"
        dashboard={dashboard}
        provider={provider}
        toolbar={toolbar}
        onDatasetOpen={() => setPanel("Canvas")}
        renderVisualLabel={visualLabel}
        emptyCanvas={(add) => (
          <CanvasStart
            hasData={Object.keys(doc.datasets).length > 0}
            onImport={pickData}
            onSample={loadSample}
            add={add}
          />
        )}
        brand={
          <a className="studio-brand" href={`${site}/`} aria-label="Tauler home">
            <img src={logo} className="studio-light-logo" alt="Tauler" />
            <img src={logoDark} className="studio-dark-logo" alt="Tauler" />
            <em>Studio</em>
          </a>
        }
      />
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");
createRoot(root).render(
  <StrictMode>{isDemo ? <Demo provider={local} download={download} /> : <Studio />}</StrictMode>,
);
