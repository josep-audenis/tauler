import type { Command, DashboardDocument } from "@tauler/core";
import { useEffect, useId, useState } from "react";
import type { ResolvedTheme } from "../format.js";
import { TableRenderer } from "../renderers.js";
import type { DatasetState } from "../useDatasets.js";
import { Problem } from "../widgetFrame.js";

/** Rows shown in the data preview drawer. */
export const PREVIEW_ROWS = 50;

function JsonEditor({
  label,
  value,
  onApply,
}: {
  label: string;
  value: unknown;
  onApply: (parsed: unknown) => void;
}) {
  const id = useId();
  const text = value === undefined ? "" : JSON.stringify(value, null, 2);
  const [draft, setDraft] = useState(text);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(text), [text]);
  return (
    <div className="tauler-json">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        spellCheck={false}
        rows={6}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      {error && <p className="tauler-error">{error}</p>}
      <button
        type="button"
        disabled={draft === text}
        onClick={() => {
          try {
            onApply(draft.trim() === "" ? null : JSON.parse(draft));
            setError(null);
          } catch (e) {
            setError(`Not valid JSON: ${(e as Error).message}`);
          }
        }}
      >
        Apply
      </button>
    </div>
  );
}

/**
 * Bottom drawer for one dataset: its fields and types, the first rows, and its query and
 * transforms as JSON. shortcut: transforms are edited as JSON (validated by the command); a
 * step-by-step transform builder is a later editor task.
 */
export function DataPreview({
  doc,
  id,
  state,
  theme,
  run,
  onClose,
  canEdit,
}: {
  doc: DashboardDocument;
  id: string;
  state: DatasetState | undefined;
  theme: ResolvedTheme;
  run: (label: string, command: Command) => boolean;
  onClose: () => void;
  canEdit: boolean;
}) {
  const dataset = doc.datasets[id];
  if (!dataset) return null;
  return (
    <section className="tauler-preview" aria-label={`Dataset ${id}`}>
      <header className="tauler-panel-header">
        <strong>{id}</strong>
        <span className="tauler-muted">from {dataset.source}</span>
        {state?.status === "ready" && (
          <span className="tauler-fields">
            {state.frame.fields.map((f) => (
              <span
                key={f.name}
                className="tauler-chip"
                title={f.nullable ? "nullable" : undefined}
              >
                {f.name} <em>{f.type}</em>
              </span>
            ))}
          </span>
        )}
        <button type="button" className="tauler-link" onClick={onClose}>
          Close
        </button>
      </header>
      <div className="tauler-preview-body">
        <div className="tauler-preview-table">
          {!state || state.status === "loading" ? (
            <p className="tauler-muted">Loading…</p>
          ) : state.status === "error" ? (
            <Problem title="Data unavailable" issues={state.errors} />
          ) : (
            <TableRenderer
              id={`preview-${id}`}
              widget={{
                type: "table",
                options: { maxRows: PREVIEW_ROWS, grid: { density: "compact" } },
              }}
              frame={state.frame}
              theme={theme}
            />
          )}
        </div>
        {canEdit && (
          <div className="tauler-preview-side">
            <JsonEditor
              label="Query"
              value={dataset.query}
              onApply={(v) =>
                run("Query changed", {
                  type: "dataset.update",
                  payload: { id, changes: { query: v } },
                })
              }
            />
            <JsonEditor
              label="Transforms"
              value={dataset.transforms}
              onApply={(v) =>
                run("Transforms changed", {
                  type: "dataset.update",
                  payload: { id, changes: { transforms: v } },
                })
              }
            />
          </div>
        )}
      </div>
    </section>
  );
}
