import {
  builtinWidgets,
  type Command,
  type Dashboard,
  validateReferences,
  type WidgetRegistry,
} from "@tauler/core";
import type { DatasetProvider } from "@tauler/data";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DashboardViewer,
  useDashboardDocument,
  useReportVariables,
  useResolvedTheme,
} from "../DashboardViewer.js";
import { builtinRenderers, type WidgetRenderers } from "../renderers.js";
import { useDatasets } from "../useDatasets.js";
import { Canvas } from "./Canvas.js";
import { addVisual, DataPanel } from "./DataPanel.js";
import { DataPreview } from "./DataPreview.js";
import { Inspector } from "./Inspector.js";
import { PageBar } from "./PageBar.js";
import { Ribbon, type RibbonTab } from "./Ribbon.js";
import { defaultRibbonTabs } from "./ribbonItems.js";
import { followAutoTitle } from "./suggest.js";

export interface EditorPermissions {
  canAddWidgets?: boolean;
  canDeleteWidgets?: boolean;
  /** Change what visuals show and how, their titles, and the theme. */
  canEditWidgets?: boolean;
  /** Move and resize visuals, and manage pages and the grid. */
  canEditLayout?: boolean;
  /** Add/remove datasets, browse sources, edit queries and transforms. */
  canEditData?: boolean;
}

export interface DashboardEditorProps {
  /** The engine instance to edit. Hosts subscribe to it for persistence (`dashboard.subscribe`). */
  dashboard: Dashboard;
  provider: DatasetProvider;
  renderers?: WidgetRenderers;
  /** Widget definitions offered in the palette. Should match the dashboard's registry. */
  widgets?: WidgetRegistry;
  permissions?: EditorPermissions;
  /** Host actions in the toolbar (open, save, import data…). */
  toolbar?: ReactNode;
  /** Shown at the start of the toolbar. */
  brand?: ReactNode;
  /** Formatting and insert tabs under the toolbar: `false` hides them, an array replaces them. */
  ribbon?: boolean | readonly RibbonTab[];
  /** Replaces the standard empty-canvas message. The optional callback adds a visual when allowed. */
  emptyCanvas?: ReactNode | ((add: ((type: string) => void) | undefined) => ReactNode);
  /** Renders a visual's palette label while retaining its accessible name. */
  renderVisualLabel?: (type: string, displayName: string) => ReactNode;
  /** Lets hosts reveal the canvas when the data panel opens a dataset preview. */
  onDatasetOpen?: (id: string) => void;
  className?: string;
}

interface Status {
  message: string;
  error: boolean;
}

/**
 * Embeddable visual editor. Every change goes through `dashboard.execute`, the same validated
 * commands the SDK, CLI and agents use, so edits from anywhere show up here and vice versa.
 */
export function DashboardEditor({
  dashboard,
  provider,
  renderers = builtinRenderers,
  widgets = builtinWidgets,
  permissions = {},
  toolbar,
  brand,
  ribbon = true,
  emptyCanvas,
  renderVisualLabel,
  onDatasetOpen,
  className,
}: DashboardEditorProps) {
  const doc = useDashboardDocument(dashboard);
  // One variable state for the canvas and Preview, so filters survive switching modes.
  const { values: variables, setVariable, runtime, setRuntime } = useReportVariables(doc);
  const datasets = useDatasets(doc, provider, "all", { variables });
  const [chosenPage, setPage] = useState<string | undefined>(undefined);
  const page = doc.pages?.some((p) => p.id === chosenPage) ? chosenPage : doc.pages?.[0]?.id;
  const theme = useResolvedTheme(doc);
  const [selected, setSelected] = useState<string | null>(null);
  const [activeDataset, setActiveDataset] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [status, setStatusState] = useState<Status>({ message: "", error: false });
  const root = useRef<HTMLDivElement>(null);

  const can = {
    addWidgets: permissions.canAddWidgets ?? true,
    deleteWidgets: permissions.canDeleteWidgets ?? true,
    editWidgets: permissions.canEditWidgets ?? true,
    editLayout: permissions.canEditLayout ?? true,
    editData: permissions.canEditData ?? true,
  };

  const setStatus = useCallback(
    (message: string, error = false) => setStatusState({ message, error }),
    [],
  );

  const run = useCallback(
    (label: string, command: Command | Command[]) => {
      const commands = (Array.isArray(command) ? command : [command]).flatMap((c) =>
        followAutoTitle(dashboard.document, c, widgets),
      );
      const result = dashboard.transaction(commands);
      if (result.ok) setStatus(label);
      else
        setStatus(
          `${label} failed: ${result.errors.map((e) => `${e.message}${e.path ? ` (${e.path})` : ""}`).join("; ")}`,
          true,
        );
      return result.ok;
    },
    [dashboard, setStatus, widgets],
  );

  const select = (id: string | null) => {
    setSelected(id);
    // Deleting the selected visual removes what had focus; keep it here, so Ctrl+Z still works.
    if (id === null && selected && !dashboard.document.widgets[selected])
      root.current?.focus({ preventScroll: true });
  };

  const visualContext = {
    doc,
    dashboard,
    datasets,
    widgets,
    selected,
    onSelect: select,
    activeDataset,
    run,
    page,
  };
  const addVisualToPage = (type: string) => addVisual(visualContext, type);
  const canvasEmpty =
    typeof emptyCanvas === "function"
      ? emptyCanvas(can.addWidgets ? addVisualToPage : undefined)
      : emptyCanvas;

  const ribbonTabs = ribbon === true ? defaultRibbonTabs : ribbon || [];

  // Selection may point at a widget removed by undo, an import or another client.
  useEffect(() => {
    if (selected && !doc.widgets[selected]) setSelected(null);
    if (activeDataset && !doc.datasets[activeDataset]) setActiveDataset(null);
  }, [doc, selected, activeDataset]);

  // Undo/redo anywhere in the editor except while typing in a field.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest(
        "input, textarea, select, [contenteditable]",
      );
      if (typing || !(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        setStatus(dashboard.undo() ? "Undo" : "Nothing to undo");
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        setStatus(dashboard.redo() ? "Redo" : "Nothing to redo");
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [dashboard, setStatus]);

  const warnings = useMemo(
    () => validateReferences(doc, widgets).filter((i) => i.severity === "warning"),
    [doc, widgets],
  );
  const loading = Object.values(datasets).filter((d) => d.status === "loading").length;
  const failing = Object.values(datasets).filter((d) => d.status === "error").length;

  return (
    <div
      ref={root}
      tabIndex={-1}
      className={`tauler-editor${className ? ` ${className}` : ""}`}
      data-theme={theme.dark ? "dark" : "light"}
      data-preview={preview ? "" : undefined}
    >
      <header className="tauler-toolbar">
        {brand}
        <span className="tauler-doc-title">{doc.metadata.title}</span>
        <span className="tauler-spacer" />
        <button
          type="button"
          className="tauler-undo"
          disabled={!dashboard.canUndo}
          onClick={() => setStatus(dashboard.undo() ? "Undo" : "")}
          title="Undo (Ctrl+Z)"
        >
          Undo
        </button>
        <button
          type="button"
          className="tauler-redo"
          disabled={!dashboard.canRedo}
          onClick={() => setStatus(dashboard.redo() ? "Redo" : "")}
          title="Redo (Ctrl+Y)"
        >
          Redo
        </button>
        <button
          type="button"
          className="tauler-toggle-preview"
          aria-pressed={preview}
          onClick={() => setPreview((p) => !p)}
        >
          {preview ? "Edit" : "Preview"}
        </button>
        {toolbar}
      </header>
      <div className="tauler-editor-workspace">
        <Ribbon
          tabs={ribbonTabs}
          hidden={preview}
          context={{
            doc,
            dashboard,
            widgets,
            selected,
            page,
            can,
            run,
            onSelect: select,
            onPage: setPage,
            addVisual: addVisualToPage,
            renderVisualLabel,
          }}
        />
        {preview ? (
          <main className="tauler-editor-main tauler-editor-preview">
            <DashboardViewer
              document={doc}
              provider={provider}
              renderers={renderers}
              variables={runtime}
              onVariablesChange={setRuntime}
              {...(page ? { page, onPageChange: setPage } : {})}
            />
          </main>
        ) : (
          <div className="tauler-editor-body">
            <DataPanel
              doc={doc}
              dashboard={dashboard}
              provider={provider}
              datasets={datasets}
              widgets={widgets}
              selected={selected}
              onSelect={select}
              activeDataset={activeDataset}
              onActiveDataset={(id) => {
                setActiveDataset(id);
                if (id !== null) onDatasetOpen?.(id);
              }}
              run={run}
              setStatus={setStatus}
              can={{ addWidgets: can.addWidgets, editData: can.editData }}
              page={page}
              addVisual={addVisualToPage}
              renderVisualLabel={renderVisualLabel}
            />
            <main className="tauler-editor-main">
              <PageBar
                doc={doc}
                page={page}
                onSelect={setPage}
                run={run}
                editable={can.editLayout}
              />
              <div className="tauler-canvas-scroll">
                <Canvas
                  page={page}
                  variables={variables}
                  setVariable={setVariable}
                  doc={doc}
                  dashboard={dashboard}
                  datasets={datasets}
                  theme={theme}
                  renderers={renderers}
                  widgets={widgets}
                  selected={selected}
                  onSelect={select}
                  run={run}
                  editable={{
                    layout: can.editLayout,
                    delete: can.deleteWidgets,
                    add: can.addWidgets,
                  }}
                  onDropVisual={(type, at) => addVisual(visualContext, type, at)}
                  emptyCanvas={canvasEmpty}
                />
              </div>
              {activeDataset && (
                <DataPreview
                  doc={doc}
                  id={activeDataset}
                  state={datasets[activeDataset]}
                  theme={theme}
                  run={run}
                  onClose={() => setActiveDataset(null)}
                  canEdit={can.editData}
                />
              )}
            </main>
            <Inspector
              doc={doc}
              selected={selected}
              datasets={datasets}
              widgets={widgets}
              run={run}
              onSelect={select}
              canDelete={can.deleteWidgets}
              canAdd={can.addWidgets}
              canEdit={can.editWidgets}
              canEditLayout={can.editLayout}
              canEditData={can.editData}
            />
          </div>
        )}
      </div>
      <footer className="tauler-statusbar" role="status">
        <span className={status.error ? "tauler-error" : undefined}>{status.message}</span>
        <span className="tauler-spacer" />
        {loading > 0 && <span>Loading {loading}…</span>}
        {failing > 0 && (
          <span className="tauler-error">
            {failing} dataset{failing > 1 ? "s" : ""} failing
          </span>
        )}
        <span title={warnings.map((w) => w.message).join("\n")}>
          {warnings.length} warning{warnings.length === 1 ? "" : "s"}
        </span>
        <span className="tauler-muted">rev {dashboard.revision}</span>
      </footer>
    </div>
  );
}
