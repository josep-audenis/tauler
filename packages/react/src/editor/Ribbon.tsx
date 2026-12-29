import type { Command, Dashboard, DashboardDocument, WidgetRegistry } from "@tauler/core";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { DatasetState } from "../useDatasets.js";

/** The panels beside the canvas: sources, datasets and variables, or every setting of a visual. */
export type EditorPanel = "data" | "inspector";

/** What ribbon items read and act on. Changes go through `run`, like everywhere in the editor. */
export interface RibbonContext {
  doc: DashboardDocument;
  dashboard: Dashboard;
  widgets: WidgetRegistry;
  /** Results by dataset id, for the fields they have. */
  datasets: Record<string, DatasetState>;
  /** Id of the selected visual. */
  selected: string | null;
  /** Page on the canvas; undefined for single-page reports. */
  page: string | undefined;
  can: {
    addWidgets: boolean;
    deleteWidgets: boolean;
    editWidgets: boolean;
    editLayout: boolean;
    editData: boolean;
  };
  /** Runs commands as one undo step and reports `label` or the error in the status bar. */
  run: (label: string, command: Command | Command[]) => boolean;
  onSelect: (id: string | null) => void;
  onPage: (id: string) => void;
  /** Adds a visual on the current page, with data suggested from the current dataset. */
  addVisual: (type: string) => void;
  renderVisualLabel?: ((type: string, displayName: string) => ReactNode) | undefined;
  /** Which panels are open. */
  panels: Readonly<Record<EditorPanel, boolean>>;
  togglePanel: (panel: EditorPanel) => void;
}

export interface RibbonButton {
  /** Unique in its tab. */
  key: string;
  label: string;
  /** Shown instead of the label, or above it when `large`. */
  icon?: ReactNode;
  /** As tall as the ribbon, with icon and label. */
  large?: boolean;
  enabled?: (context: RibbonContext) => boolean;
  /** Makes it a toggle button. */
  pressed?: (context: RibbonContext) => boolean;
  onClick: (context: RibbonContext) => void;
}

/** Any other control, rendered by you. */
export interface RibbonControl {
  key: string;
  render: (context: RibbonContext) => ReactNode;
}

export type RibbonItem = RibbonButton | RibbonControl;

export interface RibbonGroup {
  /** Caption under the items. */
  label: string;
  /** One row of items, or two. */
  rows: readonly (readonly RibbonItem[])[];
  /** False disables every control in the group. */
  enabled?: (context: RibbonContext) => boolean;
}

export interface RibbonTab {
  key: string;
  label: string;
  groups: readonly RibbonGroup[];
  /** Shows the tab only while this holds, in the accent colour: for what is selected, say. */
  when?: (context: RibbonContext) => boolean;
}

export interface RibbonProps {
  tabs: readonly RibbonTab[];
  context: RibbonContext;
  /** Hides the ribbon while keeping its open tab (the editor's preview mode). */
  hidden?: boolean;
}

/** Tabs of captioned groups above the editor, like an office suite's ribbon. */
export function Ribbon({ tabs: all, context, hidden = false }: RibbonProps) {
  const uid = useId();
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [collapsed, setCollapsed] = useState(false);
  const tabs = all.filter((t) => !t.when || t.when(context));
  const tab = tabs.find((t) => t.key === chosen) ?? tabs[0];
  if (!tab) return null;

  function onKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = tabs.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setChosen(tabs[next]?.key);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  }

  return (
    <div className="tauler-ribbon" hidden={hidden}>
      <div className="tauler-ribbon-bar">
        <div className="tauler-ribbon-tabs" role="tablist" aria-label="Ribbon">
          {tabs.map((t, index) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`${uid}-${t.key}`}
              aria-selected={t === tab}
              aria-controls={collapsed ? undefined : `${uid}-panel`}
              tabIndex={t === tab ? 0 : -1}
              data-contextual={t.when ? "" : undefined}
              onClick={() => {
                setChosen(t.key);
                setCollapsed(false);
              }}
              onKeyDown={(e) => onKey(e, index)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <PanelToggle panel="data" label="Data" side="M9 4v16" context={context} />
        <PanelToggle panel="inspector" label="Settings" side="M15 4v16" context={context} />
        <button
          type="button"
          className="tauler-ribbon-collapse"
          aria-expanded={!collapsed}
          aria-label="Ribbon controls"
          title={collapsed ? "Show the ribbon" : "Collapse the ribbon"}
          onClick={() => setCollapsed((c) => !c)}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d={collapsed ? "m6 9 6 6 6-6" : "m6 15 6-6 6 6"} />
          </svg>
        </button>
      </div>
      {!collapsed && (
        <div
          className="tauler-ribbon-panel"
          role="tabpanel"
          id={`${uid}-panel`}
          aria-labelledby={`${uid}-${tab.key}`}
        >
          {tab.groups.map((group) => (
            <fieldset
              key={group.label}
              className="tauler-ribbon-group"
              aria-label={group.label}
              disabled={group.enabled ? !group.enabled(context) : false}
            >
              <div className="tauler-ribbon-rows">
                {group.rows.map((row) => (
                  <div key={row.map((item) => item.key).join()} className="tauler-ribbon-row">
                    {row.map((item) => (
                      <Item key={item.key} item={item} context={context} />
                    ))}
                  </div>
                ))}
              </div>
              <span className="tauler-ribbon-caption" aria-hidden="true">
                {group.label}
              </span>
            </fieldset>
          ))}
        </div>
      )}
    </div>
  );
}

function PanelToggle({
  panel,
  label,
  side,
  context,
}: {
  panel: EditorPanel;
  label: string;
  /** The line that marks the panel in the picture. */
  side: string;
  context: RibbonContext;
}) {
  const open = context.panels[panel];
  return (
    <button
      type="button"
      className="tauler-ribbon-panel-toggle"
      aria-label={`${label} panel`}
      aria-pressed={open}
      title={`${open ? "Close" : "Open"} the ${label.toLowerCase()} panel`}
      onClick={() => context.togglePanel(panel)}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d={`M3 4h18v16H3Z${side}`} />
      </svg>
      <span>{label}</span>
    </button>
  );
}

export interface RibbonDropdownProps {
  label: string;
  icon: ReactNode;
  /** The panel's content. Call `close` when something was chosen. */
  children: (close: () => void) => ReactNode;
}

/**
 * A large ribbon button that opens a panel under the ribbon. Escape, a click elsewhere, or dragging
 * something out of it closes it.
 */
export function RibbonDropdown({ label, icon, children }: RibbonDropdownProps) {
  const uid = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Under its button, but never past the ribbon's right edge or the bottom of the editor, where
  // nothing would scroll to the rest of it.
  useLayoutEffect(() => {
    const ribbon = button.current?.closest(".tauler-ribbon")?.getBoundingClientRect();
    if (!open || !ribbon || !button.current || !panel.current) return;
    const left = button.current.getBoundingClientRect().left - ribbon.left;
    const most = ribbon.width - panel.current.offsetWidth - 8;
    panel.current.style.left = `${Math.max(8, Math.min(left, most))}px`;
    const editor = button.current.closest(".tauler-editor")?.getBoundingClientRect().bottom;
    const bottom = Math.min(window.innerHeight, editor ?? Number.POSITIVE_INFINITY);
    panel.current.style.maxHeight = `${Math.max(160, Math.min(560, bottom - ribbon.bottom - 12))}px`;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer, true);
    return () => document.removeEventListener("pointerdown", onPointer, true);
  }, [open]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: closes what its button opened; the controls inside take the keys.
    <div
      ref={root}
      className="tauler-ribbon-dropdown"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className="tauler-ribbon-large"
        aria-expanded={open}
        aria-controls={open ? uid : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        <span>
          {label}
          <svg className="tauler-ribbon-chevron" aria-hidden="true" viewBox="0 0 24 24">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: dragging from it is a shortcut; its buttons do the same.
        <div
          ref={panel}
          id={uid}
          className="tauler-ribbon-popup"
          data-dragging={dragging ? "" : undefined}
          // Out of the way of the canvas, once the browser has its picture of what is dragged.
          // Removing it here would end the drag.
          onDragStart={() => setTimeout(() => setDragging(true))}
          onDragEnd={() => {
            setDragging(false);
            setOpen(false);
          }}
        >
          {children(() => {
            setOpen(false);
            button.current?.focus();
          })}
        </div>
      )}
    </div>
  );
}

function Item({ item, context }: { item: RibbonItem; context: RibbonContext }) {
  if ("render" in item) return item.render(context);
  return (
    <button
      type="button"
      className={item.large ? "tauler-ribbon-large" : undefined}
      aria-label={item.label}
      title={item.label}
      aria-pressed={item.pressed?.(context)}
      disabled={item.enabled ? !item.enabled(context) : false}
      onClick={() => item.onClick(context)}
    >
      {item.icon}
      {(item.large || !item.icon) && <span>{item.label}</span>}
    </button>
  );
}
