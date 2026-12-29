import {
  type ChannelDefinition,
  type Command,
  type DashboardDocument,
  type EncodingChannel,
  TIME_UNITS,
  type TimeUnit,
} from "@tauler/core";
import type { LogicalType } from "@tauler/data";
import { useId, useState } from "react";
import type { DatasetState } from "../useDatasets.js";
import { droppedField, FIELD_MIME } from "./drag.js";
import { bindField, bindSettings, encodingTypeOf, fitSettings, groupFields } from "./suggest.js";

/** What a visual shows, one labelled row each: used by the inspector and the ribbon. */
interface VisualRowProps {
  doc: DashboardDocument;
  /** Id of the visual. */
  id: string;
  run: (label: string, command: Command | Command[]) => boolean;
}

export function DatasetSelect({ doc, id, run }: VisualRowProps) {
  const uid = useId();
  return (
    <div className="tauler-row">
      <label htmlFor={uid}>Dataset</label>
      <select
        id={uid}
        value={doc.widgets[id]?.dataset ?? ""}
        onChange={(e) =>
          run("Dataset changed", {
            type: "widget.update",
            payload: { id, changes: { dataset: e.target.value || null } },
          })
        }
      >
        <option value="">—</option>
        {Object.keys(doc.datasets).map((d) => (
          <option key={d}>{d}</option>
        ))}
      </select>
    </div>
  );
}

/** The field a channel shows, chosen in a list or dropped from the data panel. */
export function FieldWell({
  doc,
  id,
  channel,
  spec,
  datasets,
  run,
  canEdit = true,
}: VisualRowProps & {
  channel: string;
  spec: ChannelDefinition;
  datasets: Record<string, DatasetState>;
  canEdit?: boolean;
}) {
  const uid = useId();
  const widget = doc.widgets[id];
  if (!widget) return null;
  const state = widget.dataset ? datasets[widget.dataset] : undefined;
  const fields = state?.status === "ready" ? state.frame.fields : [];
  const fieldInfo = widget.dataset ? doc.datasets[widget.dataset]?.fieldInfo : undefined;
  const binding = widget.encoding?.[channel];
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping a dragged field is a shortcut; the select in the row does the same from the keyboard.
    <div
      className="tauler-row tauler-well"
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
              bindField(dropped.field, info, binding, fieldInfo),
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
                { type: "widget.update", payload: { id, changes: { dataset: dropped.dataset } } },
                setField,
              ],
        );
      }}
    >
      <label htmlFor={uid} title={spec.description}>
        {spec.label}
        {spec.required ? "" : " (optional)"}
      </label>
      <select
        id={uid}
        value={binding?.field ?? ""}
        onChange={(e) =>
          run("Field changed", {
            type: "widget.setEncoding",
            payload: {
              id,
              channel,
              value: e.target.value
                ? fitSettings(
                    bindField(e.target.value, fieldInfo, binding),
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
        {binding && !fields.some((f) => f.name === binding.field) && (
          <option>{binding.field}</option>
        )}
      </select>
      <BindingSettings
        spec={spec}
        binding={binding}
        type={fields.find((f) => f.name === binding?.field)?.type}
        onChange={(settings) => {
          if (binding)
            run("Field changed", {
              type: "widget.setEncoding",
              payload: { id, channel, value: bindSettings(binding, settings, fieldInfo) },
            });
        }}
      />
    </div>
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

/** Text committed on Enter or when the field is left, as one undo step. */
export function TitleInput({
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
