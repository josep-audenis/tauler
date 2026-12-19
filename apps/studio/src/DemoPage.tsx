import type { DatasetProvider } from "@tauler/data";
import { DashboardViewer, useDashboardDocument } from "@tauler/react";
import { DashboardEditor } from "@tauler/react/editor";
import { useState } from "react";
import { docs, sections } from "../../../docs/brand/navigation.js";
import logo from "../../../docs/brand/tauler-lockup.svg";
import { createDemoDashboard } from "./demo.js";
import { EditorPanels, visualLabel } from "./StudioControls.js";
import "./demo.css";

const site = import.meta.env.BASE_URL === "/playground/" ? "" : "https://tauler.josepaudenis.com";

interface DemoProps {
  provider: DatasetProvider;
  download: (name: string, text: string) => void;
}

export function Demo({ provider, download }: DemoProps) {
  const [dashboard, setDashboard] = useState(createDemoDashboard);
  const [editing, setEditing] = useState(false);
  const [panel, setPanel] = useState("Canvas");
  const [generation, setGeneration] = useState(0);

  function reset() {
    setDashboard(createDemoDashboard());
    setEditing(false);
    setPanel("Canvas");
    setGeneration((n) => n + 1);
  }

  const document = useDashboardDocument(dashboard);
  const title = document.metadata.title;
  return (
    <div className={editing ? "demo is-editing" : "demo"}>
      <header className="site-header">
        <div className="mast">
          <a href={`${site}/`} aria-label="Tauler home">
            <img src={logo} width="128" height="27" alt="Tauler" />
          </a>
          <nav aria-label="Main">
            {sections.map(({ text, link }) => (
              <a
                key={link}
                href={site + link}
                className={link === "/#charts" ? undefined : "extra"}
              >
                {text}
              </a>
            ))}
            <a href={site + docs}>Docs</a>
            <a href="#report" aria-current="page">
              Demo
            </a>
          </nav>
          <a className="destination" href={import.meta.env.BASE_URL} aria-label="Open Studio">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M3 9h18M14 9v11" />
            </svg>
            <span>Open Studio ↗</span>
          </a>
        </div>
      </header>
      <div className="demo-heading" id="report">
        <div>
          <div className="demo-kicker">
            Live demo <span>/</span> Jan – Aug 2026
          </div>
          <h1>
            {title === "Revenue pulse" ? (
              <>
                Revenue <em>pulse</em>
              </>
            ) : (
              title
            )}
          </h1>
          <p>
            {editing
              ? "Export your changes before leaving. Reset or reload to start over."
              : "Select a region or click a bar to filter the sample sales report."}
          </p>
        </div>
        <div className="demo-actions">
          <button type="button" onClick={reset}>
            <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3 3v5h5M3 8a7 7 0 1 1 .8 6" />
            </svg>
            Reset demo
          </button>
          <button
            className="demo-edit"
            type="button"
            onClick={() => {
              setPanel("Canvas");
              setEditing(!editing);
            }}
          >
            <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true">
              {editing ? (
                <>
                  <path d="M1 10Q10 -3 19 10Q10 23 1 10Z" />
                  <circle cx="10" cy="10" r="3" />
                </>
              ) : (
                <path d="M3 13 14 2l4 4L7 17l-5 1ZM11 5l4 4" />
              )}
            </svg>
            {editing ? "View dashboard" : "Edit dashboard"}
          </button>
        </div>
      </div>
      {editing ? (
        <div className="demo-editor editor-shell" data-panel={panel}>
          <EditorPanels panel={panel} setPanel={setPanel} />
          <DashboardEditor
            renderVisualLabel={visualLabel}
            onDatasetOpen={() => setPanel("Canvas")}
            dashboard={dashboard}
            provider={provider}
            toolbar={
              <button
                type="button"
                onClick={() =>
                  download("revenue-pulse.json", JSON.stringify(dashboard.toJSON(), null, 2))
                }
              >
                Export JSON
              </button>
            }
          />
        </div>
      ) : (
        <main className="demo-view">
          <DashboardViewer key={generation} document={document} provider={provider} />
          <footer>
            <span>Edits last until you reset or reload.</span>
            <a href={site + docs}>
              Read the docs <span aria-hidden="true">→</span>
            </a>
          </footer>
        </main>
      )}
    </div>
  );
}
