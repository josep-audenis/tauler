import { type Dashboard, openDashboard } from "@tauler/core";
import { createDataEngine, jsonAdapter } from "@tauler/data";
import { DashboardViewer, useDashboardDocument } from "@tauler/react";
import "@tauler/react/styles.css";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import stored from "./dashboard.json";
import "./app.css";

// The host decides what each connectionRef means. Secrets would live here, never in the document.
const provider = createDataEngine({
  adapters: [jsonAdapter],
  connections: (ref) => {
    if (ref === "sales-json") return { url: `${import.meta.env.BASE_URL}sales.json` };
    throw new Error(`Unknown connection "${ref}"`);
  },
});

function open(input: unknown): Dashboard {
  const result = openDashboard(input);
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path} ${e.message}`).join("\n"));
  return result.value;
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

function App() {
  const [dashboard] = useState(() => open(stored));
  const doc = useDashboardDocument(dashboard);
  const [message, setMessage] = useState("");

  // Every toolbar action goes through the same validated commands an agent or script would use.
  function run(
    label: string,
    action: () => { ok: boolean; errors?: { message: string }[] } | boolean,
  ) {
    const result = action();
    if (typeof result === "boolean") setMessage(result ? label : `${label}: nothing to do`);
    else
      setMessage(
        result.ok ? label : `${label} failed: ${result.errors?.map((e) => e.message).join("; ")}`,
      );
  }

  async function importFile(file: File) {
    const result = dashboard.replace(await file.text());
    setMessage(
      result.ok
        ? `Imported ${file.name}`
        : `Import failed: ${result.errors.map((e) => `${e.path} ${e.message}`).join("; ")}`,
    );
  }

  const dark = doc.theme?.mode === "dark";
  return (
    <div className="app" data-theme={dark ? "dark" : "light"}>
      <header className="toolbar">
        <strong className="brand">Tauler</strong>
        <span className="title">{doc.metadata.title}</span>
        <span className="status" role="status">
          {message}
        </span>
        <button
          type="button"
          onClick={() =>
            run("Added widget", () =>
              dashboard.execute({
                type: "widget.add",
                payload: {
                  type: "bar-chart",
                  title: "Orders by region",
                  dataset: "sales",
                  encoding: { x: { field: "region" }, y: { field: "orders" } },
                  position: { w: 6, h: 4 },
                },
              }),
            )
          }
        >
          Add chart
        </button>
        <button
          type="button"
          onClick={() =>
            run("Toggled area", () =>
              dashboard.execute({
                type: "widget.update",
                payload: {
                  id: "trend",
                  changes: {
                    options: {
                      line: {
                        area: !(
                          (doc.widgets.trend?.options?.line as { area?: boolean } | undefined)
                            ?.area ?? false
                        ),
                      },
                    },
                  },
                },
              }),
            )
          }
        >
          Toggle area
        </button>
        <button
          type="button"
          onClick={() =>
            run("Theme", () =>
              dashboard.execute({
                type: "theme.update",
                payload: { mode: dark ? "light" : "dark" },
              }),
            )
          }
        >
          {dark ? "Light" : "Dark"}
        </button>
        <button
          type="button"
          disabled={!dashboard.canUndo}
          onClick={() => run("Undo", () => dashboard.undo())}
        >
          Undo
        </button>
        <button
          type="button"
          disabled={!dashboard.canRedo}
          onClick={() => run("Redo", () => dashboard.redo())}
        >
          Redo
        </button>
        <button
          type="button"
          onClick={() =>
            download(`${doc.id}.json`, `${JSON.stringify(dashboard.toJSON(), null, 2)}\n`)
          }
        >
          Export
        </button>
        <label className="button">
          Import
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])}
          />
        </label>
      </header>
      <DashboardViewer document={doc} provider={provider} />
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
