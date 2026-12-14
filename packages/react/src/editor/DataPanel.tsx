import type { Command, Dashboard, DashboardDocument, WidgetRegistry } from "@tauler/core";
import type { DatasetProvider, SourceDescription } from "@tauler/data";
import { useState } from "react";
import type { DatasetState } from "../useDatasets.js";
import { friendlyId, suggestEncoding } from "./suggest.js";

export interface DataPanelProps {
  doc: DashboardDocument;
  dashboard: Dashboard;
  provider: DatasetProvider;
  datasets: Record<string, DatasetState>;
  widgets: WidgetRegistry;
  selected: string | null;
  onSelect: (id: string | null) => void;
  activeDataset: string | null;
  onActiveDataset: (id: string | null) => void;
  run: (label: string, command: Command | Command[]) => boolean;
  setStatus: (message: string, error?: boolean) => void;
  can: { addWidgets: boolean; editData: boolean };
}

/** Left panel: visuals to add, then the data model (sources → datasets), like a fields pane. */
export function DataPanel(props: DataPanelProps) {
  const { doc, dashboard, datasets, widgets, selected, onSelect, run, can } = props;

  function addVisual(type: string) {
    const def = widgets.get(type);
    if (!def) return;
    const selectedDataset = selected ? doc.widgets[selected]?.dataset : undefined;
    const dataset = def.requiresDataset
      ? (selectedDataset ?? props.activeDataset ?? Object.keys(doc.datasets)[0])
      : undefined;
    const state = dataset ? datasets[dataset] : undefined;
    const encoding = suggestEncoding(def, state?.status === "ready" ? state.frame : undefined);
    const before = new Set(Object.keys(dashboard.document.widgets));
    const ok = run(`Added ${def.displayName}`, {
      type: "widget.add",
      payload: {
        type,
        title: def.displayName,
        ...(dataset ? { dataset } : {}),
        ...(Object.keys(encoding).length ? { encoding } : {}),
        ...(type === "text" ? { options: { content: "Text" } } : {}),
      },
    });
    if (ok) onSelect(Object.keys(dashboard.document.widgets).find((id) => !before.has(id)) ?? null);
  }

  return (
    <nav className="tauler-sidebar" aria-label="Visuals and data">
      {can.addWidgets && (
        <section>
          <h3 className="tauler-panel-title">Visuals</h3>
          <div className="tauler-palette">
            {[...widgets.values()].map((def) => (
              <button
                key={def.type}
                type="button"
                title={def.description}
                onClick={() => addVisual(def.type)}
              >
                {def.displayName}
              </button>
            ))}
          </div>
        </section>
      )}
      <section>
        <h3 className="tauler-panel-title">Datasets</h3>
        {Object.keys(doc.datasets).length === 0 && (
          <p className="tauler-muted">No datasets yet. Import data or browse a source below.</p>
        )}
        <ul className="tauler-list">
          {Object.entries(doc.datasets).map(([id, ds]) => {
            const state = datasets[id];
            return (
              <li key={id} aria-current={props.activeDataset === id}>
                <button
                  type="button"
                  className="tauler-list-main"
                  onClick={() => props.onActiveDataset(props.activeDataset === id ? null : id)}
                >
                  <span>{id}</span>
                  <span className="tauler-muted">
                    {ds.source}
                    {state?.status === "ready"
                      ? ` · ${state.frame.rowCount} rows`
                      : state?.status === "error"
                        ? " · error"
                        : ""}
                  </span>
                </button>
                {can.editData && (
                  <button
                    type="button"
                    className="tauler-link"
                    aria-label={`Remove dataset ${id}`}
                    onClick={() =>
                      run("Removed dataset", { type: "dataset.remove", payload: { id } }) &&
                      props.activeDataset === id &&
                      props.onActiveDataset(null)
                    }
                  >
                    ×
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h3 className="tauler-panel-title">Sources</h3>
        {Object.keys(doc.sources).length === 0 && <p className="tauler-muted">No sources.</p>}
        <ul className="tauler-list">
          {Object.entries(doc.sources).map(([id, source]) => (
            <SourceRow key={id} id={id} adapter={source.adapter} {...props} />
          ))}
        </ul>
      </section>
    </nav>
  );
}

function SourceRow({
  id,
  adapter,
  doc,
  provider,
  run,
  setStatus,
  onActiveDataset,
  can,
}: DataPanelProps & { id: string; adapter: string }) {
  const [description, setDescription] = useState<SourceDescription | null>(null);
  const [busy, setBusy] = useState(false);

  async function browse() {
    if (!provider.describeSource)
      return setStatus("This data provider cannot list source contents.", true);
    setBusy(true);
    const result = await provider.describeSource(doc, id);
    setBusy(false);
    if (result.ok) setDescription(result.description);
    else setStatus(result.errors[0]?.message ?? "Discovery failed", true);
  }

  return (
    <li className="tauler-source">
      <div className="tauler-list-row">
        <span className="tauler-list-main">
          <span>{id}</span>
          <span className="tauler-muted">{adapter}</span>
        </span>
        {can.editData && (
          <button
            type="button"
            className="tauler-link"
            disabled={busy}
            onClick={() => (description ? setDescription(null) : browse())}
          >
            {description ? "Hide" : busy ? "…" : "Browse"}
          </button>
        )}
      </div>
      {description && (
        <ul className="tauler-list tauler-nested">
          {description.collections.map((c) => (
            <li key={c.name}>
              <span className="tauler-list-main">
                <span>{c.name}</span>
                <span className="tauler-muted">
                  {c.fields.length} fields{c.rowCount !== undefined ? ` · ${c.rowCount} rows` : ""}
                </span>
              </span>
              <button
                type="button"
                className="tauler-link"
                onClick={() => {
                  const dsId = friendlyId(
                    c.name === "rows" || c.name === "(root)" ? id : c.name,
                    Object.keys(doc.datasets),
                  );
                  if (
                    run("Added dataset", {
                      type: "dataset.add",
                      payload: { id: dsId, source: id, query: c.query as never },
                    })
                  )
                    onActiveDataset(dsId);
                }}
              >
                + Dataset
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
