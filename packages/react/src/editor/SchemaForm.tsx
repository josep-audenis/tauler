import { mergePatch } from "@tauler/core";
import { createContext, type ReactNode, useContext, useEffect, useId, useState } from "react";

/**
 * Format pane generated from JSON Schema (what `describeWidget`, `styleJsonSchema` and
 * `themeJsonSchema` return). Custom widgets get a format pane for free by declaring options.
 *
 * Every edit is reported as a JSON Merge Patch relative to `value` (`null` = reset to default),
 * which maps 1:1 onto the `*.update` commands. Nested objects become collapsible sections.
 */
export interface JsonSchema {
  type?: string | string[];
  title?: string;
  description?: string;
  control?: "color" | "field" | "fields" | "textarea" | "variable";
  enum?: unknown[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  additionalProperties?: JsonSchema | boolean;
  minimum?: number;
  maximum?: number;
  anyOf?: JsonSchema[];
}

export interface SchemaFormProps {
  schema: JsonSchema;
  value: Record<string, unknown> | undefined;
  onChange: (patch: Record<string, unknown>) => void;
  /** Field names of the bound dataset, for `field`/`fields` controls. */
  fields?: readonly string[];
  /** Property names to leave out (edited elsewhere). */
  omit?: readonly string[];
  /** Report variable ids, for `variable` controls (slicers). */
  variables?: readonly string[];
}

/** Variable ids for nested `variable` controls, without threading a prop through every level. */
const VariableChoices = createContext<readonly string[] | undefined>(undefined);

const humanize = (name: string) =>
  name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const typeOf = (s: JsonSchema) =>
  Array.isArray(s.type) ? s.type.find((t) => t !== "null") : s.type;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A reasonable starting value when the user adds an item. */
export function defaultFor(schema: JsonSchema): unknown {
  if (schema.enum) return schema.enum[0];
  if (schema.anyOf?.[0]) return defaultFor(schema.anyOf[0]);
  switch (typeOf(schema)) {
    case "boolean":
      return false;
    case "integer":
    case "number":
      return Math.max(0, schema.minimum ?? 0);
    case "string":
      return schema.control === "color" ? "#bf452a" : "";
    case "array":
      return [];
    case "object":
      return Object.fromEntries(
        (schema.required ?? []).map((k) => [k, defaultFor(schema.properties?.[k] ?? {})]),
      );
    default:
      return null;
  }
}

export function SchemaForm(props: SchemaFormProps) {
  const inherited = useContext(VariableChoices);
  const variables = props.variables ?? inherited;
  return (
    <VariableChoices.Provider value={variables}>
      <SchemaFields {...props} />
    </VariableChoices.Provider>
  );
}

function SchemaFields({ schema, value, onChange, fields = [], omit = [] }: SchemaFormProps) {
  const entries = Object.entries(schema.properties ?? {}).filter(([name]) => !omit.includes(name));
  // Leaf fields first, then sections, like a format pane.
  const leaves = entries.filter(([, s]) => !(typeOf(s) === "object" && s.properties));
  const sections = entries.filter(([, s]) => typeOf(s) === "object" && s.properties);
  return (
    <div className="tauler-form">
      {leaves.map(([name, s]) => (
        <Field
          key={name}
          name={name}
          schema={s}
          value={value?.[name]}
          fields={fields}
          required={schema.required?.includes(name) ?? false}
          onChange={(v) => onChange({ [name]: v })}
        />
      ))}
      {sections.map(([name, s]) => (
        <details key={name} className="tauler-section" open={value?.[name] !== undefined}>
          <summary>{s.title ?? humanize(name)}</summary>
          <SchemaForm
            schema={s}
            value={isObject(value?.[name]) ? (value?.[name] as Record<string, unknown>) : undefined}
            fields={fields}
            onChange={(patch) => onChange({ [name]: patch })}
          />
        </details>
      ))}
    </div>
  );
}

interface FieldProps {
  name: string;
  schema: JsonSchema;
  value: unknown;
  fields: readonly string[];
  /** Required properties get no "Auto"/reset choice. */
  required?: boolean;
  /** New value, or null to reset. For records: a merge patch. */
  onChange: (value: unknown) => void;
}

function Row({
  label,
  help,
  htmlFor,
  children,
  onReset,
}: {
  label: string;
  help?: string | undefined;
  htmlFor?: string;
  children: ReactNode;
  onReset?: (() => void) | undefined;
}) {
  return (
    <div className="tauler-row">
      <label htmlFor={htmlFor} title={help}>
        {label}
      </label>
      <div className="tauler-row-control">
        {children}
        {onReset && (
          <button
            type="button"
            className="tauler-reset"
            onClick={onReset}
            title="Reset to default"
            aria-label={`Reset ${label}`}
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}

/** Text-like inputs commit on blur or Enter, so typing makes one undo step, not one per key. */
function CommitInput({
  id,
  value,
  type = "text",
  onCommit,
  ...rest
}: {
  id: string;
  value: string;
  type?: string;
  onCommit: (v: string) => void;
  min?: number;
  max?: number;
  step?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      {...rest}
      id={id}
      type={type}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

/** One value's control. Internal: the format pane and the ribbon share it. */
export function Field({ name, schema, value, fields, required = false, onChange }: FieldProps) {
  const id = useId();
  const label = schema.title ?? humanize(name);
  const help = schema.description;
  const reset = value !== undefined && !required ? () => onChange(null) : undefined;
  const type = typeOf(schema);

  if (schema.enum) {
    return (
      <Row label={label} help={help} htmlFor={id}>
        <select
          id={id}
          value={value === undefined ? "" : String(value)}
          onChange={(e) =>
            onChange(
              e.target.value === "" ? null : schema.enum?.find((o) => String(o) === e.target.value),
            )
          }
        >
          {(!required || value === undefined) && (
            <option value="">{required ? "—" : "Default"}</option>
          )}
          {schema.enum.map((o) => (
            <option key={String(o)} value={String(o)}>
              {humanize(String(o))}
            </option>
          ))}
        </select>
      </Row>
    );
  }
  if (type === "boolean") {
    return (
      <Row label={label} help={help} htmlFor={id}>
        <select
          id={id}
          value={value === undefined ? "" : value ? "on" : "off"}
          onChange={(e) => onChange(e.target.value === "" ? null : e.target.value === "on")}
        >
          <option value="">Default</option>
          <option value="on">On</option>
          <option value="off">Off</option>
        </select>
      </Row>
    );
  }
  if (type === "integer" || type === "number") {
    return (
      <Row label={label} help={help} htmlFor={id} onReset={reset}>
        <CommitInput
          id={id}
          type="number"
          value={value === undefined ? "" : String(value)}
          step={type === "integer" ? "1" : "any"}
          {...(schema.minimum !== undefined && schema.minimum > -1e15
            ? { min: schema.minimum }
            : {})}
          {...(schema.maximum !== undefined && schema.maximum < 1e15
            ? { max: schema.maximum }
            : {})}
          onCommit={(v) =>
            onChange(v === "" ? null : type === "integer" ? Math.round(Number(v)) : Number(v))
          }
        />
      </Row>
    );
  }
  // Number or text (e.g. a colour rule's value): numbers typed stay numbers.
  if (
    !type &&
    schema.anyOf?.length &&
    schema.anyOf.every((s) => s.type === "number" || s.type === "string")
  ) {
    return (
      <Row label={label} help={help} htmlFor={id} onReset={reset}>
        <CommitInput
          id={id}
          value={value === undefined || value === null ? "" : String(value)}
          onCommit={(v) =>
            onChange(v === "" ? null : /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v)
          }
        />
      </Row>
    );
  }
  if (type === "string" && schema.control === "color") {
    return (
      <Row label={label} help={help} htmlFor={id} onReset={reset}>
        <input
          id={id}
          type="color"
          data-empty={typeof value === "string" ? undefined : ""}
          value={typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "#ffffff"}
          onChange={(e) => onChange(e.target.value)}
        />
        <CommitInput
          id={`${id}-hex`}
          value={typeof value === "string" ? value : ""}
          placeholder="Default"
          onCommit={(v) => onChange(v === "" ? null : v)}
        />
      </Row>
    );
  }
  if (type === "string" && schema.control === "variable") {
    return <VariableSelect id={id} label={label} help={help} value={value} onChange={onChange} />;
  }
  if (type === "string" && schema.control === "field") {
    return (
      <Row label={label} help={help} htmlFor={id}>
        <select
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">—</option>
          {fields.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </Row>
    );
  }
  if (type === "string") {
    if (schema.control === "textarea") {
      return (
        <div className="tauler-row tauler-row-stacked">
          <label htmlFor={id}>{label}</label>
          <TextArea
            id={id}
            value={typeof value === "string" ? value : ""}
            onCommit={(v) => onChange(v)}
          />
        </div>
      );
    }
    return (
      <Row label={label} help={help} htmlFor={id} onReset={reset}>
        <CommitInput
          id={id}
          value={typeof value === "string" ? value : ""}
          placeholder="Default"
          onCommit={(v) => onChange(v === "" ? null : v)}
        />
      </Row>
    );
  }
  if (type === "array" && schema.items) {
    return (
      <ArrayField
        label={label}
        help={help}
        schema={schema.items}
        control={schema.control}
        value={Array.isArray(value) ? value : undefined}
        fields={fields}
        onChange={onChange}
      />
    );
  }
  if (type === "object" && isObject(schema.additionalProperties)) {
    return (
      <RecordField
        label={label}
        help={help}
        schema={schema.additionalProperties}
        value={isObject(value) ? value : undefined}
        fields={fields}
        onChange={onChange}
      />
    );
  }
  return null;
}

function TextArea({
  id,
  value,
  onCommit,
}: {
  id: string;
  value: string;
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      id={id}
      rows={4}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
    />
  );
}

function ArrayField({
  label,
  help,
  schema,
  control,
  value,
  fields,
  onChange,
}: {
  label: string;
  help?: string | undefined;
  schema: JsonSchema;
  control?: string | undefined;
  value: unknown[] | undefined;
  fields: readonly string[];
  onChange: (v: unknown) => void;
}) {
  const items = value ?? [];
  const set = (next: unknown[]) => onChange(next.length === 0 ? null : next);

  if (control === "fields") {
    // Ordered field picker: checked fields, in dataset order.
    const chosen = new Set(items.map(String));
    return (
      <fieldset className="tauler-fieldset">
        <legend title={help}>{label}</legend>
        {fields.length === 0 && <p className="tauler-muted">No fields yet: bind a dataset.</p>}
        {fields.map((f) => (
          <label key={f} className="tauler-check">
            <input
              type="checkbox"
              checked={chosen.has(f)}
              onChange={(e) =>
                set(
                  e.target.checked
                    ? fields.filter((x) => chosen.has(x) || x === f)
                    : items.filter((x) => x !== f),
                )
              }
            />
            {f}
          </label>
        ))}
      </fieldset>
    );
  }
  const objectItems = typeOf(schema) === "object" && schema.properties;
  return (
    <fieldset className="tauler-fieldset">
      <legend title={help}>{label}</legend>
      {items.map((item, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: list items have no identity beyond position.
        <div key={index} className="tauler-array-item">
          {objectItems ? (
            <SchemaForm
              schema={schema}
              value={isObject(item) ? item : {}}
              fields={fields}
              onChange={(patch) =>
                set(items.map((x, i) => (i === index ? mergePatch(x, patch) : x)))
              }
            />
          ) : (
            <Field
              name={`${label} ${index + 1}`}
              schema={{ ...schema, title: `${index + 1}` }}
              value={item}
              fields={fields}
              onChange={(v) =>
                set(items.map((x, i) => (i === index ? (v ?? defaultFor(schema)) : x)))
              }
            />
          )}
          <button
            type="button"
            className="tauler-link"
            onClick={() => set(items.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="tauler-link"
        onClick={() => set([...items, defaultFor(schema)])}
      >
        + Add
      </button>
    </fieldset>
  );
}

function RecordField({
  label,
  help,
  schema,
  value,
  fields,
  onChange,
}: {
  label: string;
  help?: string | undefined;
  schema: JsonSchema;
  value: Record<string, unknown> | undefined;
  fields: readonly string[];
  onChange: (patch: unknown) => void;
}) {
  const [key, setKey] = useState("");
  const id = useId();
  return (
    <fieldset className="tauler-fieldset">
      <legend title={help}>{label}</legend>
      {Object.entries(value ?? {}).map(([k, v]) => (
        <div key={k} className="tauler-array-item">
          <Field
            name={k}
            schema={{ ...schema, title: k }}
            value={v}
            fields={fields}
            onChange={(next) => onChange({ [k]: next ?? null })}
          />
          <button type="button" className="tauler-link" onClick={() => onChange({ [k]: null })}>
            Remove
          </button>
        </div>
      ))}
      <div className="tauler-row-control">
        <input
          id={id}
          aria-label={`New ${label} key`}
          placeholder="Name (e.g. series)"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          list={`${id}-fields`}
        />
        <datalist id={`${id}-fields`}>
          {fields.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <button
          type="button"
          className="tauler-link"
          disabled={key.trim() === ""}
          onClick={() => {
            onChange({ [key.trim()]: defaultFor(schema) });
            setKey("");
          }}
        >
          + Add
        </button>
      </div>
    </fieldset>
  );
}

function VariableSelect({
  id,
  label,
  help,
  value,
  onChange,
}: {
  id: string;
  label: string;
  help: string | undefined;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const variables = useContext(VariableChoices) ?? [];
  return (
    <Row label={label} help={help} htmlFor={id}>
      <select
        id={id}
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">—</option>
        {variables.map((v) => (
          <option key={v}>{v}</option>
        ))}
        {typeof value === "string" && value !== "" && !variables.includes(value) && (
          <option>{value}</option>
        )}
      </select>
    </Row>
  );
}
