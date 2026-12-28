import {
  type ChannelDefinition,
  type Command,
  crossFilterCommands,
  type DashboardDocument,
  type EncodingChannel,
  optionsJsonSchema,
  pageOf,
  styleJsonSchema,
  TIME_UNITS,
  type TimeUnit,
  themeJsonSchema,
  type WidgetRegistry,
} from "@tauler/core";
import type { LogicalType } from "@tauler/data";
import { useId, useMemo, useState } from "react";
import type { DatasetState } from "../useDatasets.js";
import { droppedField, FIELD_MIME } from "./drag.js";
import { type JsonSchema, SchemaForm } from "./SchemaForm.js";
import { bindField, bindSettings, encodingTypeOf, fitSettings, groupFields } from "./suggest.js";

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
  const fieldInfo = widget?.dataset ? doc.datasets[widget.dataset]?.fieldInfo : undefined;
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
                <div className="tauler-row">
                  <label htmlFor={`${uid}-ds`}>Dataset</label>
                  <select
                    id={`${uid}-ds`}
                    value={widget.dataset ?? ""}
                    onChange={(e) => update("Dataset changed", { dataset: e.target.value || null })}
                  >
                    <option value="">—</option>
                    {Object.keys(doc.datasets).map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </div>
              )}
              {def &&
                Object.entries(def.channels).map(([channel, spec]) => (
                  // biome-ignore lint/a11y/noStaticElementInteractions: dropping a dragged field is a shortcut; the select in the row does the same from the keyboard.
                  <div
                    className="tauler-row tauler-well"
                    key={channel}
                    onDragOver={(e) => {
                      if (!canEdit || !e.dataTransfer.types.includes(FIELD_MIME)) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "copy";
                    }}
                    onDrop={(e) => {
                      const dropped = droppedField(e.dataTransfer);
                      if (!dropped || !canEdit) return;
                      e.preventDefault();
                      const from = datasets[dropped.dataset];
                      const type =
                        from?.status === "ready"
                          ? from.frame.fields.find((f) => f.name === dropped.field)?.type
                          : undefined;
                      const info = doc.datasets[dropped.dataset]?.fieldInfo;
                      const setField = {
                        type: "widget.setEncoding",
                        payload: {
                          id,
                          channel,
                          value: fitSettings(
                            bindField(dropped.field, info, widget.encoding?.[channel], fieldInfo),
                            spec,
                            type,
                            info,
                          ),
                        },
                      } as const;
                      // A field from another dataset brings its dataset along, in one undo step.
                      run(
                        "Field changed",
                        dropped.dataset === widget.dataset
                          ? setField
                          : [
                              {
                                type: "widget.update",
                                payload: { id, changes: { dataset: dropped.dataset } },
                              },
                              setField,
                            ],
                      );
                    }}
                  >
                    <label htmlFor={`${uid}-${channel}`} title={spec.description}>
                      {spec.label}
                      {spec.required ? "" : " (optional)"}
                    </label>
                    <select
                      id={`${uid}-${channel}`}
                      value={widget.encoding?.[channel]?.field ?? ""}
                      onChange={(e) =>
                        run("Field changed", {
                          type: "widget.setEncoding",
                          payload: {
                            id,
                            channel,
                            value: e.target.value
                              ? fitSettings(
                                  bindField(e.target.value, fieldInfo, widget.encoding?.[channel]),
                                  spec,
                                  fields.find((f) => f.name === e.target.value)?.type,
                                  fieldInfo,
                                )
                              : null,
                          },
                        })
                      }
                    >
                      <option value="">—</option>
                      {groupFields(fields, fieldInfo).map(([group, list]) => {
                        const options = list.map((f) => (
                          <option key={f.name} value={f.name} title={fieldInfo?.[f.name]?.hint}>
                            {fieldInfo?.[f.name]?.label ?? f.name} · {f.type}
                          </option>
                        ));
                        return group === undefined ? (
                          options
                        ) : (
                          <optgroup key={group} label={group}>
                            {options}
                          </optgroup>
                        );
                      })}
                      {widget.encoding?.[channel] &&
                        !fields.some((f) => f.name === widget.encoding?.[channel]?.field) && (
                          <option>{widget.encoding[channel].field}</option>
                        )}
                    </select>
                    <BindingSettings
                      spec={spec}
                      binding={widget.encoding?.[channel]}
                      type={fields.find((f) => f.name === widget.encoding?.[channel]?.field)?.type}
                      onChange={(settings) => {
                        const binding = widget.encoding?.[channel];
                        if (binding)
                          run("Field changed", {
                            type: "widget.setEncoding",
                            payload: {
                              id,
                              channel,
                              value: bindSettings(binding, settings, fieldInfo),
                            },
                          });
                      }}
                    />
                  </div>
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

const AGGREGATES = {
  sum: "Sum",
  avg: "Average",
  min: "Lowest",
  max: "Highest",
  count: "Count",
  countDistinct: "Count distinct",
  first: "First",
  last: "Last",
} as const;

/** Both settings, each as it is or removed. */
interface BindingChoice {
  timeUnit: EncodingChannel["timeUnit"] | undefined;
  aggregate: EncodingChannel["aggregate"] | undefined;
}

/** Variable type for the values of a field. */
const VARIABLE_TYPES: Partial<Record<LogicalType, "number" | "boolean" | "date">> = {
  integer: "number",
  number: "number",
  boolean: "boolean",
  date: "date",
  timestamp: "date",
};

/** How a bound field is grouped: dates by period, measures by an aggregation. */
function BindingSettings({
  spec,
  binding,
  type,
  onChange,
}: {
  spec: ChannelDefinition;
  binding: EncodingChannel | undefined;
  type: LogicalType | undefined;
  onChange: (settings: BindingChoice) => void;
}) {
  if (!binding) return null;
  const isDate = type !== undefined && encodingTypeOf(type) === "temporal";
  return (
    <>
      {spec.timeUnit && (isDate || binding.timeUnit) && (
        <select
          className="tauler-well-setting"
          aria-label={`${spec.label}: group dates by`}
          value={binding.timeUnit ?? ""}
          onChange={(e) =>
            onChange({
              timeUnit: (e.target.value || undefined) as TimeUnit | undefined,
              aggregate: binding.aggregate,
            })
          }
        >
          <option value="">Each date</option>
          {TIME_UNITS.map((unit) => (
            <option key={unit} value={unit}>
              By {unit}
            </option>
          ))}
        </select>
      )}
      {spec.aggregate && (
        <select
          className="tauler-well-setting"
          aria-label={`${spec.label}: summarise by`}
          value={binding.aggregate ?? "sum"}
          onChange={(e) =>
            onChange({
              timeUnit: binding.timeUnit,
              aggregate:
                e.target.value === "sum" ? undefined : (e.target.value as keyof typeof AGGREGATES),
            })
          }
        >
          {Object.entries(AGGREGATES).map(([operation, name]) => (
            <option key={operation} value={operation}>
              {name}
            </option>
          ))}
        </select>
      )}
    </>
  );
}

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
        <p className="tauler-muted">Clicking can also set a variable: add one in the left panel.</p>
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

function TitleInput({
  id,
  value,
  onCommit,
}: {
  id: string;
  value: string;
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setDraft(value);
  }
  return (
    <input
      id={id}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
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
