import type { Command, Dashboard, DashboardDocument, WidgetRegistry } from "@tauler/core";
import { type KeyboardEvent, type ReactNode, useId, useState } from "react";

/** What ribbon items read and act on. Changes go through `run`, like everywhere in the editor. */
export interface RibbonContext {
  doc: DashboardDocument;
  dashboard: Dashboard;
  widgets: WidgetRegistry;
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
}

export interface RibbonProps {
  tabs: readonly RibbonTab[];
  context: RibbonContext;
  /** Hides the ribbon while keeping its open tab (the editor's preview mode). */
  hidden?: boolean;
}

/** Tabs of captioned groups above the editor, like an office suite's ribbon. */
export function Ribbon({ tabs, context, hidden = false }: RibbonProps) {
  const uid = useId();
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [collapsed, setCollapsed] = useState(false);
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
