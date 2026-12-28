import { isVariableRef, MAX_BINS, type Transform } from "@tauler/core";
import { useId } from "react";
import type { ValueLabels } from "../format.js";

type Step = Transform;
type StepOf<T extends Step["type"]> = Extract<Step, { type: T }>;

const OPERATORS = [
  ["eq", "="],
  ["neq", "≠"],
  ["gt", ">"],
  ["gte", "≥"],
  ["lt", "<"],
  ["lte", "≤"],
  ["between", "between"],
  ["in", "in list"],
  ["contains", "contains"],
  ["isEmpty", "is empty"],
  ["notEmpty", "is not empty"],
  ["isNull", "has no value"],
  ["notNull", "has a value"],
] as const;
/** Operators without a value to compare with. */
const UNARY: readonly string[] = ["isEmpty", "notEmpty", "isNull", "notNull"];
const OPERATIONS = ["sum", "avg", "min", "max", "count", "countDistinct", "first", "last"] as const;

/** A new step of each type, with the first field filled in where one is needed. */
const NEW_STEP: Record<Step["type"], (field: string) => Step> = {
  // Starts harmless (keeps every row with a value) until the user picks an operator.
  filter: (field) => ({ type: "filter", field, operator: "notEmpty" }),
  sort: (field) => ({ type: "sort", by: [{ field, order: "asc" }] }),
  limit: () => ({ type: "limit", count: 100 }),
  top: (field) => ({ type: "top", field, by: field, count: 5 }),
  calculate: () => ({ type: "calculate", as: "new_field", expression: "1" }),
  aggregate: (field) => ({
    type: "aggregate",
    groupBy: [field],
    measures: [{ operation: "count", as: "count" }],
  }),
  bin: (field) => ({ type: "bin", field, bins: 10 }),
  select: (field) => ({ type: "select", fields: [field] }),
  rename: (field) => ({ type: "rename", fields: { [field]: `${field}_renamed` } }),
  join: (field) => ({ type: "join", dataset: "", on: [{ left: field, right: field }] }),
};
const STEP_LABELS: Record<Step["type"], string> = {
  filter: "Filter rows",
  sort: "Sort",
  limit: "Keep first rows",
  top: "Top N + Other",
  calculate: "Calculated field",
  aggregate: "Group and summarise",
  bin: "Group into ranges",
  select: "Keep fields",
  rename: "Rename fields",
  join: "Join a dataset",
};

const list = (text: string) =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const pairs = (text: string) =>
  list(text).map((p) => {
    const [a = "", b = ""] = p.split("=").map((s) => s.trim());
    return [a, b] as const;
  });

/**
 * A filter value typed as text: JSON where it parses (numbers, true, "quoted"), what the report
 * calls empty, true and false, else the text.
 */
export function parseValue(text: string, operator: string, labels: ValueLabels = {}): unknown {
  const one = (t: string) => {
    if (t !== "" && t === labels.empty) return null;
    if (t !== "" && t === labels.true) return true;
    if (t !== "" && t === labels.false) return false;
    try {
      return JSON.parse(t) as unknown;
    } catch {
      return t;
    }
  };
  return operator === "in" ? list(text).map(one) : one(text.trim());
}
const valueText = (v: unknown) =>
  Array.isArray(v)
    ? v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(", ")
    : typeof v === "string"
      ? v
      : v === undefined
        ? ""
        : JSON.stringify(v);

/** Text input that commits on blur or Enter, so typing makes one undo step, not one per key. */
function Text({
  label,
  value,
  onCommit,
  listId,
  width,
}: {
  label: string;
  value: string;
  /** Return false when the text was not used, to show the value in force again. */
  onCommit: (text: string) => unknown;
  listId?: string;
  width?: string;
}) {
  return (
    <input
      key={value}
      aria-label={label}
      title={label}
      defaultValue={value}
      list={listId}
      style={width ? { width } : undefined}
      onBlur={(e) => {
        const input = e.currentTarget;
        if (input.value !== value && onCommit(input.value) === false) input.value = value;
      }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

/**
 * Step-by-step editor for a dataset's transforms. Each change replaces the whole list through
 * one command, so validation and undo work as for any other edit.
 */
export function TransformBuilder({
  transforms,
  fields,
  datasets,
  variables,
  labels,
  onChange,
}: {
  transforms: readonly Step[];
  /** Field names offered as suggestions. */
  fields: readonly string[];
  /** Other datasets, for joins. */
  datasets: readonly string[];
  /** Report variable ids, for filter values. */
  variables: readonly string[];
  /** The report's names for empty, true and false, to type them in filters. */
  labels?: ValueLabels;
  onChange: (next: Step[]) => void;
}) {
  const uid = useId();
  const listId = `${uid}-fields`;
  // Returns nothing: the editor's false for a refused command must not clear what was typed.
  const set = (index: number, step: Step) => {
    onChange(transforms.map((s, i) => (i === index ? step : s)));
  };
  const move = (index: number, by: number) => {
    const next = [...transforms];
    const [step] = next.splice(index, 1);
    if (step) next.splice(index + by, 0, step);
    onChange(next);
  };

  type Measures = StepOf<"aggregate">["measures"];
  const measuresEditor = (measures: Measures, onMeasures: (next: Measures) => void) => (
    <>
      {measures.map((m, k) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: measures are positional.
        <span key={k} className="tauler-step-pair">
          <select
            aria-label={`Operation ${k + 1}`}
            value={m.operation}
            onChange={(e) =>
              onMeasures(
                measures.map((x, j) =>
                  j === k ? { ...x, operation: e.target.value as (typeof OPERATIONS)[number] } : x,
                ),
              )
            }
          >
            {OPERATIONS.map((op) => (
              <option key={op}>{op}</option>
            ))}
          </select>
          <Text
            label={`Of field ${k + 1}`}
            value={m.field ?? ""}
            listId={listId}
            onCommit={(field) =>
              onMeasures(
                measures.map((x, j) => {
                  if (j !== k) return x;
                  const { field: _, ...rest } = x;
                  return field ? { ...rest, field } : rest;
                }),
              )
            }
          />
          <Text
            label={`As ${k + 1}`}
            value={m.as}
            onCommit={(as) => onMeasures(measures.map((x, j) => (j === k ? { ...x, as } : x)))}
          />
        </span>
      ))}
      <button
        type="button"
        className="tauler-link"
        onClick={() =>
          onMeasures([...measures, { operation: "sum", field: fields[0] ?? "", as: "total" }])
        }
      >
        + measure
      </button>
    </>
  );

  function body(step: Step, index: number) {
    const update = <T extends Step["type"]>(changes: Partial<StepOf<T>>) =>
      set(index, { ...step, ...changes } as Step);
    switch (step.type) {
      case "filter": {
        type Value = typeof step.value;
        /** A typed value or a variable. */
        const operand = (label: string, value: Value, onValue: (value: Value) => void) => {
          const variable = isVariableRef(value) ? value.$var : "";
          return (
            <>
              {variables.length > 0 && (
                <select
                  aria-label={`${label} from`}
                  value={variable}
                  onChange={(e) => onValue(e.target.value ? { $var: e.target.value } : "")}
                >
                  <option value="">typed value</option>
                  {variables.map((v) => (
                    <option key={v} value={v}>
                      variable {v}
                    </option>
                  ))}
                </select>
              )}
              {!variable && (
                <Text
                  label={label}
                  value={value === null ? (labels?.empty ?? "") : valueText(value)}
                  onCommit={(text) => onValue(parseValue(text, step.operator, labels) as Value)}
                />
              )}
            </>
          );
        };
        const limits = Array.isArray(step.value) ? step.value : [];
        const limit = (label: string, at: 0 | 1) =>
          operand(label, limits[at] ?? "", (value) =>
            // Without a value there is no limit on that side.
            update({
              value: [0, 1].map((i) => {
                const v = i === at ? value : limits[i];
                return v === "" || v === undefined ? null : v;
              }),
            }),
          );
        return (
          <>
            <Text
              label="Field"
              value={step.field}
              listId={listId}
              onCommit={(field) => update({ field })}
            />
            <select
              aria-label="Operator"
              value={step.operator}
              onChange={(e) => {
                const operator = e.target.value as StepOf<"filter">["operator"];
                const { value, ...rest } = step;
                const [first = ""] = Array.isArray(value) ? value : [value];
                set(
                  index,
                  UNARY.includes(operator)
                    ? { ...rest, operator }
                    : operator === "between"
                      ? { ...rest, operator, value: [first === "" ? null : first, null] }
                      : { ...rest, operator, value: operator === "in" ? (value ?? "") : first },
                );
              }}
            >
              {OPERATORS.map(([op, label]) => (
                <option key={op} value={op}>
                  {label}
                </option>
              ))}
            </select>
            {step.operator === "between" ? (
              <>
                {limit("From", 0)}
                {limit("To", 1)}
              </>
            ) : (
              !UNARY.includes(step.operator) &&
              operand("Value", step.value, (value) => update({ value }))
            )}
          </>
        );
      }
      case "sort":
        return (
          <>
            {step.by.map((key, k) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: sort keys are positional.
              <span key={k} className="tauler-step-pair">
                <Text
                  label={`Sort field ${k + 1}`}
                  value={key.field}
                  listId={listId}
                  onCommit={(field) =>
                    update({ by: step.by.map((b, j) => (j === k ? { ...b, field } : b)) })
                  }
                />
                <select
                  aria-label={`Order ${k + 1}`}
                  value={key.order ?? "asc"}
                  onChange={(e) =>
                    update({
                      by: step.by.map((b, j) =>
                        j === k ? { ...b, order: e.target.value as "asc" | "desc" } : b,
                      ),
                    })
                  }
                >
                  <option value="asc">ascending</option>
                  <option value="desc">descending</option>
                </select>
              </span>
            ))}
            <button
              type="button"
              className="tauler-link"
              onClick={() => update({ by: [...step.by, { field: fields[0] ?? "", order: "asc" }] })}
            >
              + then by
            </button>
          </>
        );
      case "limit":
        return (
          <Text
            label="Rows"
            value={String(step.count)}
            width="6em"
            onCommit={(text) => update({ count: Number.parseInt(text, 10) || 0 })}
          />
        );
      case "top":
        return (
          <>
            <Text
              label="Top rows"
              value={String(step.count)}
              width="5em"
              onCommit={(text) => update({ count: Math.max(1, Number.parseInt(text, 10) || 1) })}
            />
            <Text
              label="Category field"
              value={step.field}
              listId={listId}
              onCommit={(field) => update({ field })}
            />
            <Text
              label="Ranked by"
              value={step.by}
              listId={listId}
              onCommit={(by) => update({ by })}
            />
            <Text
              label="Label for the rest"
              value={step.other ?? "Other"}
              onCommit={(other) => update({ other })}
            />
          </>
        );
      case "calculate":
        return (
          <>
            <Text label="New field" value={step.as} onCommit={(as) => update({ as })} />
            <Text
              label="Expression, e.g. revenue / orders"
              value={step.expression}
              width="100%"
              onCommit={(expression) => update({ expression })}
            />
          </>
        );
      case "aggregate":
        return (
          <>
            <Text
              label="Group by (comma-separated)"
              value={step.groupBy.join(", ")}
              onCommit={(text) => update({ groupBy: list(text) })}
            />
            {measuresEditor(step.measures, (measures) => update({ measures }))}
          </>
        );
      case "bin": {
        const { bins, width, ...rest } = step;
        return (
          <>
            <Text
              label="Number to group"
              value={step.field}
              listId={listId}
              onCommit={(field) => update({ field })}
            />
            <select
              aria-label="Ranges by"
              value={width === undefined ? "bins" : "width"}
              onChange={(e) =>
                set(
                  index,
                  e.target.value === "width" ? { ...rest, width: 10 } : { ...rest, bins: 10 },
                )
              }
            >
              <option value="bins">at most this many ranges</option>
              <option value="width">ranges of this width</option>
            </select>
            <Text
              label={width === undefined ? "Most ranges" : "Range width"}
              value={String(width ?? bins ?? 10)}
              width="6em"
              onCommit={(text) => {
                if (width === undefined) {
                  const most = Math.min(MAX_BINS, Math.max(2, Number.parseInt(text, 10) || 10));
                  return most === (bins ?? 10) ? false : update({ bins: most });
                }
                const typed = Number(text);
                return typed > 0 && typed !== width && Number.isFinite(typed)
                  ? update({ width: typed })
                  : false;
              }}
            />
            {measuresEditor(step.measures ?? [{ operation: "count", as: "count" }], (measures) =>
              update({ measures }),
            )}
          </>
        );
      }
      case "select":
        return (
          <Text
            label="Fields to keep (comma-separated)"
            value={step.fields.join(", ")}
            width="100%"
            onCommit={(text) => update({ fields: list(text) })}
          />
        );
      case "rename":
        return (
          <Text
            label="old = new, comma-separated"
            value={Object.entries(step.fields)
              .map(([a, b]) => `${a} = ${b}`)
              .join(", ")}
            width="100%"
            onCommit={(text) => update({ fields: Object.fromEntries(pairs(text)) })}
          />
        );
      case "join":
        return (
          <>
            <select
              aria-label="Dataset to join"
              value={step.dataset}
              onChange={(e) => update({ dataset: e.target.value })}
            >
              <option value="">—</option>
              {datasets.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
            <select
              aria-label="Join kind"
              value={step.how ?? "inner"}
              onChange={(e) => update({ how: e.target.value as "inner" | "left" })}
            >
              <option value="inner">matching rows</option>
              <option value="left">keep all rows</option>
            </select>
            <Text
              label="Keys: this = other, comma-separated"
              value={step.on
                .map((o) => (o.left === o.right ? o.left : `${o.left} = ${o.right}`))
                .join(", ")}
              onCommit={(text) =>
                update({ on: pairs(text).map(([left, right]) => ({ left, right: right || left })) })
              }
            />
          </>
        );
    }
  }

  return (
    <div className="tauler-steps">
      <datalist id={listId}>
        {fields.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      {transforms.length === 0 && (
        <p className="tauler-muted">No steps: the query's rows as they are.</p>
      )}
      <ol>
        {transforms.map((step, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps are positional and have no id.
          <li key={index} className="tauler-step">
            <div className="tauler-step-head">
              <strong>{STEP_LABELS[step.type]}</strong>
              <span>
                <button
                  type="button"
                  className="tauler-link"
                  aria-label={`Move step ${index + 1} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="tauler-link"
                  aria-label={`Move step ${index + 1} down`}
                  disabled={index === transforms.length - 1}
                  onClick={() => move(index, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="tauler-link tauler-danger"
                  aria-label={`Remove step ${index + 1}`}
                  onClick={() => onChange(transforms.filter((_, i) => i !== index))}
                >
                  ×
                </button>
              </span>
            </div>
            <div className="tauler-step-body">{body(step, index)}</div>
          </li>
        ))}
      </ol>
      <select
        aria-label="Add a step"
        value=""
        onChange={(e) => {
          const type = e.target.value as Step["type"];
          if (type) onChange([...transforms, NEW_STEP[type](fields[0] ?? "")]);
        }}
      >
        <option value="">+ Add a step…</option>
        {Object.entries(STEP_LABELS).map(([type, label]) => (
          <option key={type} value={type}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}
