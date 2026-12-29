import {
  type Command,
  crossFilterCommands,
  type DashboardDocument,
  optionsJsonSchema,
  pageOf,
  styleJsonSchema,
  themeJsonSchema,
  type WidgetRegistry,
} from "@tauler/core";
import type { LogicalType } from "@tauler/data";
import { useId, useMemo, useState } from "react";
import type { DatasetState } from "../useDatasets.js";
import { type JsonSchema, SchemaForm } from "./SchemaForm.js";
import { DatasetSelect, FieldWell, TitleInput } from "./wells.js";

export interface InspectorProps {
  doc: DashboardDocument;
  selected: string | null;
  datasets: Record<string, DatasetState>;
  widgets: WidgetRegistry;
  run: (label: string, command: Command | Command[]) => boolean;
  onSelect: (id: string | null) => void;
  canDelete: boolean;
  canAdd: boolean;
  /** Change what visuals show and how, and the theme. Default true, as the two below. */
  canEdit?: boolean;
  canEditLayout?: boolean;
  canEditData?: boolean;
}

export function Inspector(props: InspectorProps) {
  const widget = props.selected ? props.doc.widgets[props.selected] : undefined;
  return (
    <aside className="tauler-inspector" aria-label="Inspector">
      {props.selected && widget ? (
        <WidgetInspector {...props} id={props.selected} />
      ) : (
        <DashboardInspector {...props} />
      )}
    </aside>
  );
}

function WidgetInspector({
  doc,
  id,
  datasets,
  widgets,
  run,
  onSelect,
  canDelete,
  canAdd,
  canEdit = true,
  canEditLayout = true,
  canEditData = true,
}: InspectorProps & { id: string }) {
  const [tab, setTab] = useState<"data" | "format">("data");
  const uid = useId();
  const widget = doc.widgets[id];
  const item = doc.layout.items.find((i) => i.widgetId === id);
  const def = widget ? widgets.get(widget.type) : undefined;
  const state = widget?.dataset ? datasets[widget.dataset] : undefined;
  const fields = state?.status === "ready" ? state.frame.fields : [];
  const optionsSchema = useMemo(
    () => (def ? (optionsJsonSchema(def) as JsonSchema) : undefined),
    [def],
  );
  const styleSchema = useMemo(() => styleJsonSchema() as JsonSchema, []);
  if (!widget || !item) return null;
  const update = (label: string, changes: Record<string, unknown>) =>
    run(label, { type: "widget.update", payload: { id, changes } });

  return (
    <>
      <header className="tauler-panel-header">
        <select
          aria-label="Visual type"
          disabled={!canEdit}
          value={widget.type}
          onChange={(e) =>
            run("Changed visual", {
              type: "widget.changeType",
              payload: { id, type: e.target.value },
            })
          }
        >
          {[...widgets.values()].map((d) => (
            <option key={d.type} value={d.type}>
              {d.displayName}
            </option>
          ))}
          {!def && <option value={widget.type}>{widget.type}</option>}
        </select>
        <span className="tauler-muted tauler-id">{id}</span>
        {canAdd && (
          <button
            type="button"
            className="tauler-link"
            onClick={() => run("Duplicated", { type: "widget.duplicate", payload: { id } })}
          >
            Duplicate
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            className="tauler-link tauler-danger"
            onClick={() =>
              run("Deleted", { type: "widget.remove", payload: { id } }) && onSelect(null)
            }
          >
            Delete
          </button>
        )}
      </header>
      <div className="tauler-tabs" role="tablist">
        {(["data", "format"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
          >
            {t === "data" ? "Data" : "Format"}
          </button>
        ))}
      </div>
      <div className="tauler-panel-body">
        {tab === "data" ? (
          <div className="tauler-form">
            <fieldset className="tauler-gate" disabled={!canEdit}>
              <div className="tauler-row">
                <label htmlFor={`${uid}-title`}>Title</label>
                <TitleInput
                  id={`${uid}-title`}
                  value={widget.title ?? ""}
                  onCommit={(v) => update("Renamed", { title: v === "" ? null : v })}
                />
              </div>
              <div className="tauler-row">
                <label htmlFor={`${uid}-description`}>Description</label>
                <TitleInput
                  id={`${uid}-description`}
                  value={widget.description ?? ""}
                  onCommit={(v) =>
                    update("Changed description", { description: v === "" ? null : v })
                  }
                />
              </div>
              {(def ? def.requiresDataset || Object.keys(def.channels).length > 0 : true) && (
                <DatasetSelect doc={doc} id={id} run={run} />
              )}
              {def &&
                Object.entries(def.channels).map(([channel, spec]) => (
                  <FieldWell
                    key={channel}
                    doc={doc}
                    id={id}
                    channel={channel}
                    spec={spec}
                    datasets={datasets}
                    run={run}
                    canEdit={canEdit}
                  />
                ))}
              {state?.status === "error" && (
                <p className="tauler-error">{state.errors[0]?.message}</p>
              )}
              {def?.clickable && (
                <ClickInteraction
                  doc={doc}
                  id={id}
                  channels={
                    widget.type === "table"
                      ? fields.map((f) => f.name)
                      : widget.type === "matrix"
                        ? ["rows"]
                        : Object.keys(widget.encoding ?? {}).filter(
                            // A click picks a category: offering the measure would do nothing.
                            (c) =>
                              widget.encoding?.[c] &&
                              def?.channels[c]?.accepts?.join() !== "quantitative",
                          )
                  }
                  run={run}
                  canEditData={canEditData}
                  datasets={datasets}
                />
              )}
            </fieldset>
            {doc.pages && (
              <div className="tauler-row">
                <label htmlFor={`${uid}-page`}>Page</label>
                <select
                  id={`${uid}-page`}
                  disabled={!canEditLayout}
                  value={pageOf(doc, item)}
                  onChange={(e) =>
                    run("Moved to page", {
                      type: "layout.move",
                      payload: {
                        widgetId: id,
                        x: item.x,
                        y: item.y,
                        page: e.target.value,
                        collision: "push",
                      },
                    })
                  }
                >
                  {doc.pages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {def?.description && <p className="tauler-muted">{def.description}</p>}
          </div>
        ) : (
          <>
            <fieldset className="tauler-gate" disabled={!canEdit}>
              {optionsSchema && (
                <SchemaForm
                  schema={optionsSchema}
                  value={widget.options}
                  fields={fields.map((f) => f.name)}
                  variables={Object.keys(doc.variables ?? {})}
                  onChange={(patch) => update("Formatted", { options: patch })}
                />
              )}
              <details className="tauler-section" open>
                <summary>General</summary>
                <SchemaForm
                  schema={styleSchema}
                  value={widget.style}
                  onChange={(patch) => update("Formatted", { style: patch })}
                />
              </details>
            </fieldset>
            <fieldset className="tauler-gate" disabled={!canEditLayout}>
              <Position item={item} run={run} />
            </fieldset>
          </>
        )}
      </div>
    </>
  );
}

/** Variable type for the values of a field. */
const VARIABLE_TYPES: Partial<Record<LogicalType, "number" | "boolean" | "date">> = {
  integer: "number",
  number: "number",
  boolean: "boolean",
  date: "date",
  timestamp: "date",
};

/** "On click, set variable V from channel C": Power BI-style cross-filtering. */
function ClickInteraction({
  doc,
  id,
  channels,
  datasets,
  canEditData,
  run,
}: {
  doc: DashboardDocument;
  id: string;
  channels: string[];
  datasets: InspectorProps["datasets"];
  canEditData: boolean;
  run: InspectorProps["run"];
}) {
  const uid = useId();
  const click = doc.widgets[id]?.interactions?.click;
  const variables = Object.keys(doc.variables ?? {});
  const set = (variable: string, channel: string, endVariable = "") =>
    run(variable ? "Click filter set" : "Click filter removed", {
      type: "widget.update",
      payload: {
        id,
        changes: {
          interactions:
            variable && channel
              ? { click: { variable, channel, endVariable: endVariable || null } }
              : null,
        },
      },
    });
  const type = click && doc.variables?.[click.variable]?.type;
  const ends = variables.filter(
    (v) =>
      v !== click?.variable &&
      (type === "date" || type === "number") &&
      doc.variables?.[v]?.type === type,
  );
  /** Field types by name, of the datasets that have run. */
  const fields = Object.entries(datasets).flatMap(([dataset, state]) =>
    state.status === "ready" ? [[dataset, state.frame.fields] as const] : [],
  );
  function filterCommands() {
    const widget = doc.widgets[id];
    const channel = channels[0] ?? "";
    const field = widget?.type === "table" ? channel : widget?.encoding?.[channel]?.field;
    const clicked = fields
      .find(([dataset]) => dataset === widget?.dataset)?.[1]
      .find((f) => f.name === field)?.type;
    return crossFilterCommands(doc, id, channel, {
      type: VARIABLE_TYPES[clicked ?? "string"] ?? "string",
      fields: Object.fromEntries(fields.map(([d, list]) => [d, list.map((f) => f.name)])),
    });
  }
  const offersFilter = !click && canEditData && channels.length > 0;
  const others = offersFilter ? filterCommands() : [];
  return (
    <fieldset className="tauler-fieldset">
      <legend>On click</legend>
      {offersFilter && (
        <>
          <button
            type="button"
            disabled={others.length === 0}
            onClick={() => run("Click filter set", others)}
          >
            Filter other visuals
          </button>
          {others.length === 0 && (
            <p className="tauler-muted">No other visual or dataset has the clicked field yet.</p>
          )}
        </>
      )}
      {variables.length === 0 ? (
        <p className="tauler-muted">Clicking can also set a variable: add one in the data panel.</p>
      ) : (
        <>
          <div className="tauler-row">
            <label htmlFor={`${uid}-var`}>Set variable</label>
            <select
              id={`${uid}-var`}
              value={click?.variable ?? ""}
              onChange={(e) => set(e.target.value, click?.channel ?? channels[0] ?? "")}
            >
              <option value="">— nothing —</option>
              {variables.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </div>
          {click && (
            <div className="tauler-row">
              <label htmlFor={`${uid}-from`}>From</label>
              <select
                id={`${uid}-from`}
                value={click.channel}
                onChange={(e) => set(click.variable, e.target.value, click.endVariable)}
              >
                {[...new Set([click.channel, ...channels])].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
          )}
          {click && (ends.length > 0 || click.endVariable) && (
            <div className="tauler-row">
              <label htmlFor={`${uid}-end`}>Set end variable</label>
              <select
                id={`${uid}-end`}
                value={click.endVariable ?? ""}
                onChange={(e) => set(click.variable, click.channel, e.target.value)}
              >
                <option value="">— nothing —</option>
                {[...new Set([...(click.endVariable ? [click.endVariable] : []), ...ends])].map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
            </div>
          )}
        </>
      )}
    </fieldset>
  );
}

function Position({
  item,
  run,
}: {
  item: { widgetId: string; x: number; y: number; w: number; h: number };
  run: InspectorProps["run"];
}) {
  const uid = useId();
  const set = (key: "x" | "y" | "w" | "h", value: number) => {
    const next = { ...item, [key]: value };
    if (key === "x" || key === "y")
      run("Moved", {
        type: "layout.move",
        payload: { widgetId: item.widgetId, x: next.x, y: next.y, collision: "push" },
      });
    else
      run("Resized", {
        type: "layout.resize",
        payload: { widgetId: item.widgetId, w: next.w, h: next.h, collision: "push" },
      });
  };
  return (
    <div className="tauler-position">
      {(["x", "y", "w", "h"] as const).map((k) => (
        <label key={k} htmlFor={`${uid}-${k}`}>
          {{ x: "Column", y: "Row", w: "Width", h: "Height" }[k]}
          <input
            id={`${uid}-${k}`}
            type="number"
            min={k === "w" || k === "h" ? 1 : 0}
            value={item[k]}
            onChange={(e) => e.target.value !== "" && set(k, Math.round(Number(e.target.value)))}
          />
        </label>
      ))}
    </div>
  );
}

function DashboardInspector({ doc, run, canEdit = true, canEditLayout = true }: InspectorProps) {
  const uid = useId();
  const themeSchema = useMemo(() => themeJsonSchema() as JsonSchema, []);
  return (
    <>
      <header className="tauler-panel-header">
        <strong>Dashboard</strong>
      </header>
      <div className="tauler-panel-body">
        <div className="tauler-form">
          <fieldset className="tauler-gate" disabled={!canEdit}>
            <div className="tauler-row">
              <label htmlFor={`${uid}-t`}>Title</label>
              <TitleInput
                id={`${uid}-t`}
                value={doc.metadata.title}
                onCommit={(v) =>
                  v.trim() !== "" &&
                  run("Renamed", { type: "dashboard.updateMetadata", payload: { title: v } })
                }
              />
            </div>
            <div className="tauler-row">
              <label htmlFor={`${uid}-d`}>Description</label>
              <TitleInput
                id={`${uid}-d`}
                value={doc.metadata.description ?? ""}
                onCommit={(v) =>
                  run("Described", {
                    type: "dashboard.updateMetadata",
                    payload: { description: v === "" ? null : v },
                  })
                }
              />
            </div>
          </fieldset>
          <fieldset className="tauler-gate" disabled={!canEditLayout}>
            <div className="tauler-row">
              <label htmlFor={`${uid}-c`}>Grid columns</label>
              <input
                id={`${uid}-c`}
                type="number"
                min={1}
                max={48}
                value={doc.layout.columns}
                onChange={(e) =>
                  e.target.value &&
                  run("Grid changed", {
                    type: "layout.update",
                    payload: { columns: Number(e.target.value) },
                  })
                }
              />
            </div>
            <div className="tauler-row">
              <label htmlFor={`${uid}-r`}>Row height</label>
              <input
                id={`${uid}-r`}
                type="number"
                min={8}
                max={400}
                value={doc.layout.rowHeight}
                onChange={(e) =>
                  e.target.value &&
                  run("Grid changed", {
                    type: "layout.update",
                    payload: { rowHeight: Number(e.target.value) },
                  })
                }
              />
            </div>
          </fieldset>
        </div>
        <details className="tauler-section" open>
          <summary>Theme</summary>
          <fieldset className="tauler-gate" disabled={!canEdit}>
            <SchemaForm
              schema={themeSchema}
              value={doc.theme}
              onChange={(patch) => run("Theme changed", { type: "theme.update", payload: patch })}
            />
          </fieldset>
        </details>
        <p className="tauler-muted">Select a visual to edit its data and format.</p>
      </div>
    </>
  );
}
