import type { Command, Dashboard, DashboardDocument, WidgetRegistry } from "@tauler/core";
import type { DatasetProvider, SourceDescription } from "@tauler/data";
import { useId, useState } from "react";
import type { DatasetState } from "../useDatasets.js";
import { FIELD_MIME } from "./drag.js";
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
  /** Page new visuals go on. */
  page?: string | undefined;
}

/** Left panel: visuals to add, then the data model (sources → datasets), like a fields pane. */
export function DataPanel(props: DataPanelProps) {
  const { doc, dashboard, datasets, widgets, selected, onSelect, run, can } = props;

  function addVisual(type: string) {
    const def = widgets.get(type);
    if (!def) return;
    const selectedDataset = selected ? doc.widgets[selected]?.dataset : undefined;
    const usesData = def.requiresDataset || Object.keys(def.channels).length > 0;
    const dataset = usesData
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
        ...(props.page ? { page: props.page } : {}),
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
                {props.activeDataset === id && state?.status === "ready" && (
                  <ul className="tauler-field-list" aria-label={`Fields of ${id}`}>
                    {state.frame.fields.map((f) => (
                      <li
                        key={f.name}
                        draggable
                        title="Drag onto a field well in the inspector"
                        onDragStart={(e) => {
                          e.dataTransfer.setData(
                            FIELD_MIME,
                            JSON.stringify({ dataset: id, field: f.name }),
                          );
                          e.dataTransfer.setData("text/plain", f.name);
                          e.dataTransfer.effectAllowed = "copy";
                        }}
                      >
                        {f.name} <em>{f.type}</em>
                      </li>
                    ))}
                  </ul>
                )}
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
      <Variables {...props} />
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

const VARIABLE_TYPES = ["string", "number", "date", "boolean"] as const;

/** Report variables: what slicers and click interactions set, and datasets filter on. */
function Variables({ doc, run, can }: DataPanelProps) {
  const uid = useId();
  const [adding, setAdding] = useState(false);
  const [id, setId] = useState("");
  const [type, setType] = useState<(typeof VARIABLE_TYPES)[number]>("string");
  const [multiple, setMultiple] = useState(false);
  const entries = Object.entries(doc.variables ?? {});
  function add() {
    if (
      run("Added variable", {
        type: "variable.add",
        payload: { id, type, ...(multiple ? { multiple } : {}) },
      })
    ) {
      setAdding(false);
      setId("");
    }
  }
  return (
    <section>
      <h3 className="tauler-panel-title">Variables</h3>
      {entries.length === 0 && !adding && (
        <p className="tauler-muted">
          Variables filter datasets: use {'{ "$var": "name" }'} in a query or filter, then set it
          with a slicer or a click.
        </p>
      )}
      <ul className="tauler-list">
        {entries.map(([name, v]) => (
          <li key={name}>
            <span className="tauler-list-main">
              <span>{name}</span>
              <span className="tauler-muted">
                {v.type}
                {v.multiple ? " list" : ""}
              </span>
            </span>
            {can.editData && (
              <button
                type="button"
                className="tauler-link"
                aria-label={`Remove variable ${name}`}
                onClick={() =>
                  run("Removed variable", { type: "variable.remove", payload: { id: name } })
                }
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      {can.editData &&
        (adding ? (
          <form
            className="tauler-variable-form"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input
              aria-label="Variable name"
              placeholder="name"
              value={id}
              onChange={(e) => setId(e.target.value)}
            />
            <select
              aria-label="Variable type"
              value={type}
              onChange={(e) => setType(e.target.value as (typeof VARIABLE_TYPES)[number])}
            >
              {VARIABLE_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <label htmlFor={`${uid}-multi`}>
              <input
                id={`${uid}-multi`}
                type="checkbox"
                checked={multiple}
                onChange={(e) => setMultiple(e.target.checked)}
              />{" "}
              Multiple
            </label>
            <button type="submit" disabled={id === ""}>
              Add
            </button>
            <button type="button" className="tauler-link" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" className="tauler-link" onClick={() => setAdding(true)}>
            + Variable
          </button>
        ))}
    </section>
  );
}
