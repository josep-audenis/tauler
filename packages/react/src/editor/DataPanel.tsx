import {
  autoTitle,
  type Command,
  DATE_PRESETS,
  type Dashboard,
  type DashboardDocument,
  friendlyId,
  RelativeDateSchema,
  type Variable,
  type WidgetRegistry,
} from "@tauler/core";
import type { DatasetProvider, SourceDescription } from "@tauler/data";
import { type ReactNode, useId, useState } from "react";
import type { DatasetState } from "../useDatasets.js";
import { FIELD_MIME, VISUAL_MIME } from "./drag.js";
import { groupFields, suggestEncoding } from "./suggest.js";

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
  /** Adds a visual of a type, on the page, with data suggested from the current dataset. */
  addVisual: (type: string) => void;
  /** Renders a visual's palette label while retaining its accessible name. */
  renderVisualLabel?: ((type: string, displayName: string) => ReactNode) | undefined;
}

export type AddVisualContext = Pick<
  DataPanelProps,
  "doc" | "dashboard" | "datasets" | "widgets" | "selected" | "onSelect" | "activeDataset" | "run"
> & { page?: string | undefined };

/**
 * Add a visual of `type`: on the open dataset, else that of the selected visual, else the first,
 * with suggested fields and an automatic title, at `position` or below the others.
 */
export function addVisual(
  ctx: AddVisualContext,
  type: string,
  position?: { x: number; y: number },
): void {
  const { doc, dashboard, datasets, widgets, selected } = ctx;
  const def = widgets.get(type);
  if (!def) return;
  const selectedDataset = selected ? doc.widgets[selected]?.dataset : undefined;
  const usesData = def.requiresDataset || Object.keys(def.channels).length > 0;
  const dataset = usesData
    ? (ctx.activeDataset ?? selectedDataset ?? Object.keys(doc.datasets)[0])
    : undefined;
  const state = dataset ? datasets[dataset] : undefined;
  const encoding = suggestEncoding(
    def,
    state?.status === "ready" ? state.frame : undefined,
    dataset ? doc.datasets[dataset]?.fieldInfo : undefined,
  );
  const before = new Set(Object.keys(dashboard.document.widgets));
  const ok = ctx.run(`Added ${def.displayName}`, {
    type: "widget.add",
    payload: {
      type,
      title: autoTitle({ type, encoding, ...(dataset ? { dataset } : {}) }) ?? def.displayName,
      ...(dataset ? { dataset } : {}),
      ...(Object.keys(encoding).length ? { encoding } : {}),
      ...(type === "text" ? { options: { content: "Text" } } : {}),
      ...(ctx.page ? { page: ctx.page } : {}),
      ...(position ? { position: placed(position, def.defaultSize, doc.layout.columns) } : {}),
    },
  });
  if (ok)
    ctx.onSelect(Object.keys(dashboard.document.widgets).find((id) => !before.has(id)) ?? null);
}

/** A default-size box at a grid cell, kept inside the grid's columns. */
function placed(at: { x: number; y: number }, size: { w: number; h: number }, columns: number) {
  const w = Math.min(size.w, columns);
  return { x: Math.max(0, Math.min(at.x, columns - w)), y: Math.max(0, at.y), w, h: size.h };
}

/** Left panel: visuals to add, then the data model (sources → datasets), like a fields pane. */
export function DataPanel(props: DataPanelProps) {
  const { doc, datasets, widgets, run, can } = props;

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
                aria-label={def.displayName}
                title={`${def.description} Click to add, or drag onto the canvas.`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(VISUAL_MIME, def.type);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => props.addVisual(def.type)}
              >
                {props.renderVisualLabel?.(def.type, def.displayName) ?? def.displayName}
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
                    {groupFields(state.frame.fields, ds.fieldInfo).map(([group, fields]) => [
                      group !== undefined && (
                        <li key={`group:${group}`} className="tauler-field-group">
                          {group}
                        </li>
                      ),
                      ...fields.map((f) => {
                        const { label, hint } = ds.fieldInfo?.[f.name] ?? {};
                        return (
                          <li
                            key={f.name}
                            draggable
                            title={[
                              label && f.name,
                              hint,
                              "Drag onto a field well in the inspector",
                            ]
                              .filter(Boolean)
                              .join("\n")}
                            onDragStart={(e) => {
                              e.dataTransfer.setData(
                                FIELD_MIME,
                                JSON.stringify({ dataset: id, field: f.name }),
                              );
                              e.dataTransfer.setData("text/plain", f.name);
                              e.dataTransfer.effectAllowed = "copy";
                            }}
                          >
                            {label ?? f.name} <em>{f.type}</em>
                            {hint && <small className="tauler-field-hint">{hint}</small>}
                          </li>
                        );
                      }),
                    ])}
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

/** What a date variable starts as: nothing, or the first or last day of a relative period. */
function DateDefault({
  name,
  variable,
  run,
}: {
  name: string;
  variable: Variable;
  run: DataPanelProps["run"];
}) {
  const relative = RelativeDateSchema.safeParse(variable.default);
  const fixed = variable.default !== undefined && !relative.success;
  return (
    <select
      className="tauler-variable-default"
      aria-label={`Default of ${name}`}
      title="Value when the report opens"
      value={
        relative.success ? `${relative.data.bound} ${relative.data.$period}` : fixed ? "fixed" : ""
      }
      onChange={(e) => {
        const [bound, $period] = e.target.value.split(" ");
        run("Default changed", {
          type: "variable.update",
          payload: { id: name, changes: { default: $period ? { $period, bound } : null } },
        });
      }}
    >
      <option value="">No default</option>
      {fixed && (
        <option value="fixed" disabled>
          {String(variable.default)}
        </option>
      )}
      {(["start", "end"] as const).map((bound) => (
        <optgroup key={bound} label={bound === "start" ? "First day of" : "Last day of"}>
          {Object.entries(DATE_PRESETS).map(([preset, label]) => (
            <option key={preset} value={`${bound} ${preset}`}>
              {label}: {bound}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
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
            {can.editData && v.type === "date" && !v.multiple && (
              <DateDefault name={name} variable={v} run={run} />
            )}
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
