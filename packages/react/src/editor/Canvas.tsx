import {
  type Command,
  type Dashboard,
  type DashboardDocument,
  type JsonValue,
  type LayoutItem,
  pageOf,
  type VariableValues,
  type WidgetRegistry,
  widgetDataKey,
} from "@tauler/core";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { dashboardRootProps } from "../DashboardViewer.js";
import type { ResolvedTheme } from "../format.js";
import type { WidgetRenderers } from "../renderers.js";
import type { DatasetState } from "../useDatasets.js";
import { WidgetFrame } from "../widgetFrame.js";
import { VISUAL_MIME } from "./drag.js";

interface Drag {
  id: string;
  mode: "move" | "resize";
  startX: number;
  startY: number;
  origin: LayoutItem;
  colStep: number;
  rowStep: number;
  current: LayoutItem;
}

/** Another person editing the dashboard: the `peers` of a shared dashboard (`@tauler/collab`). */
export interface EditorPeer {
  clientID: number;
  name: string;
  /** Hex colour of their outline. */
  color: string;
  /** The widget they have selected. */
  selected: string | null;
}

export interface CanvasProps {
  doc: DashboardDocument;
  dashboard: Dashboard;
  datasets: Record<string, DatasetState>;
  theme: ResolvedTheme;
  renderers: WidgetRenderers;
  widgets: WidgetRegistry;
  selected: string | null;
  onSelect: (id: string | null) => void;
  run: (label: string, command: Command | Command[]) => boolean;
  editable: { layout: boolean; delete: boolean; add: boolean };
  /** Page shown; undefined for single-page reports. */
  page?: string | undefined;
  /** Live variable values, so slicers and click filters work while editing. */
  variables?: VariableValues;
  setVariable?: (id: string, value: JsonValue) => void;
  /** A visual type dropped from the palette at a grid cell. */
  onDropVisual?: (type: string, at: { x: number; y: number }) => void;
  /** Replaces the standard empty-canvas message. */
  emptyCanvas?: ReactNode | undefined;
  /** The others here: the widget each has selected is outlined, with their name. */
  peers?: readonly EditorPeer[];
}

/** Grid metrics in pixels, read from the rendered grid so CSS stays the single source of truth. */
function metrics(root: HTMLElement, columns: number, rowHeight: number) {
  const css = getComputedStyle(root);
  const gap = Number.parseFloat(css.columnGap) || 0;
  const inner =
    root.clientWidth -
    (Number.parseFloat(css.paddingLeft) || 0) -
    (Number.parseFloat(css.paddingRight) || 0);
  const colWidth = (inner - gap * (columns - 1)) / columns;
  return { colStep: colWidth + gap, rowStep: rowHeight + (Number.parseFloat(css.rowGap) || 0) };
}

export function Canvas({
  doc,
  dashboard,
  datasets,
  theme,
  renderers,
  widgets,
  selected,
  onSelect,
  run,
  editable,
  page,
  variables,
  setVariable,
  onDropVisual,
  emptyCanvas,
  peers = [],
}: CanvasProps) {
  const root = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const { columns, rowHeight } = doc.layout;
  const items = doc.layout.items.filter((item) => pageOf(doc, item) === page);

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: globalThis.PointerEvent) => {
      const dx = Math.round((e.clientX - drag.startX) / drag.colStep);
      const dy = Math.round((e.clientY - drag.startY) / drag.rowStep);
      const o = drag.origin;
      const current =
        drag.mode === "move"
          ? { ...o, x: Math.min(Math.max(0, o.x + dx), columns - o.w), y: Math.max(0, o.y + dy) }
          : { ...o, w: Math.min(Math.max(1, o.w + dx), columns - o.x), h: Math.max(1, o.h + dy) };
      setDrag((d) => (d ? { ...d, current } : d));
    };
    const onUp = () => {
      setDrag(null);
      const { origin: o, current: c, id, mode } = drag;
      if (mode === "move" && (c.x !== o.x || c.y !== o.y))
        run("Moved", {
          type: "layout.move",
          payload: { widgetId: id, x: c.x, y: c.y, collision: "push" },
        });
      if (mode === "resize" && (c.w !== o.w || c.h !== o.h))
        run("Resized", {
          type: "layout.resize",
          payload: { widgetId: id, w: c.w, h: c.h, collision: "push" },
        });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [drag, columns, run]);

  function start(e: PointerEvent<HTMLElement>, item: LayoutItem, mode: Drag["mode"]) {
    if (e.button !== 0 || !root.current) return;
    // First, so a value being typed in a panel commits to the visual it was typed for.
    e.currentTarget.focus({ preventScroll: true });
    onSelect(item.widgetId);
    if (!editable.layout) return;
    // No text selection while dragging. Charts are exempt: ECharts detects clicks (cross-filtering)
    // from mouse events that a prevented pointerdown suppresses; CSS stops selection there instead.
    if (!(e.target as Element).closest(".tauler-chart")) e.preventDefault();
    e.stopPropagation();
    const { colStep, rowStep } = metrics(root.current, columns, rowHeight);
    setDrag({
      id: item.widgetId,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origin: item,
      colStep,
      rowStep,
      current: item,
    });
  }

  function onKey(e: KeyboardEvent, item: LayoutItem) {
    const id = item.widgetId;
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const delta = step[e.key];
    if (delta && editable.layout) {
      e.preventDefault();
      const [dx, dy] = delta;
      if (e.shiftKey) {
        const w = Math.min(Math.max(1, item.w + dx), columns - item.x);
        const h = Math.max(1, item.h + dy);
        if (w !== item.w || h !== item.h)
          run("Resized", {
            type: "layout.resize",
            payload: { widgetId: id, w, h, collision: "push" },
          });
      } else {
        const x = Math.min(Math.max(0, item.x + dx), columns - item.w);
        const y = Math.max(0, item.y + dy);
        if (x !== item.x || y !== item.y)
          run("Moved", { type: "layout.move", payload: { widgetId: id, x, y, collision: "push" } });
      }
    } else if ((e.key === "Delete" || e.key === "Backspace") && editable.delete) {
      e.preventDefault();
      if (run("Deleted", { type: "widget.remove", payload: { id } })) onSelect(null);
    } else if (e.key === "d" && (e.ctrlKey || e.metaKey) && editable.add) {
      e.preventDefault();
      const before = new Set(Object.keys(dashboard.document.widgets));
      if (run("Duplicated", { type: "widget.duplicate", payload: { id } })) {
        onSelect(Object.keys(dashboard.document.widgets).find((w) => !before.has(w)) ?? id);
      }
    } else if (e.key === "Escape") onSelect(null);
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: clicking empty canvas clears the selection; keyboard users press Escape on a widget.
    // biome-ignore lint/a11y/useKeyWithClickEvents: see above.
    <div
      ref={root}
      {...dashboardRootProps(doc, theme, "tauler-canvas")}
      onClick={(e) => e.target === e.currentTarget && onSelect(null)}
      onDragOver={(e) => {
        if (!onDropVisual || !editable.add || !e.dataTransfer.types.includes(VISUAL_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(e) => {
        const type = e.dataTransfer.getData(VISUAL_MIME);
        const el = root.current;
        if (!type || !el || !onDropVisual || !editable.add) return;
        e.preventDefault();
        const { colStep, rowStep } = metrics(el, columns, rowHeight);
        const css = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const left = e.clientX - rect.left - (Number.parseFloat(css.paddingLeft) || 0);
        const top = e.clientY - rect.top - (Number.parseFloat(css.paddingTop) || 0);
        onDropVisual(type, {
          x: Math.max(0, Math.floor(left / colStep)),
          y: Math.max(0, Math.floor(top / rowStep)),
        });
      }}
      data-dragging={drag ? drag.mode : undefined}
    >
      {items.map((stored) => {
        const widget = doc.widgets[stored.widgetId];
        if (!widget) return null;
        const item = drag?.id === stored.widgetId ? drag.current : stored;
        const isSelected = selected === stored.widgetId;
        const here = peers.filter((peer) => peer.selected === stored.widgetId);
        const names = here.map((peer) => peer.name).join(", ");
        return (
          <WidgetFrame
            key={stored.widgetId}
            item={item}
            className={`tauler-editable${isSelected ? " tauler-selected" : ""}`}
            content={{
              id: stored.widgetId,
              widget,
              state: datasets[widgetDataKey(doc, widget) ?? ""],
              fieldInfo: doc.datasets[widget.dataset ?? ""]?.fieldInfo,
              renderers,
              theme,
              widgets,
              ...(variables ? { variables } : {}),
              setVariable,
            }}
            tabIndex={0}
            aria-selected={isSelected}
            data-peer={here.length > 0 ? "" : undefined}
            style={here[0] ? ({ "--te-peer": here[0].color } as CSSProperties) : undefined}
            onPointerDown={(e) => {
              const target = e.target as HTMLElement;
              if (target.closest("input, select, textarea, button, a, .tauler-resize")) return;
              start(e, stored, "move");
            }}
            onFocus={() => onSelect(stored.widgetId)}
            onKeyDown={(e) => e.target === e.currentTarget && onKey(e, stored)}
          >
            {here.length > 0 && (
              <span className="tauler-peer" title={`Selected by ${names}`}>
                {names}
              </span>
            )}
            {isSelected && editable.layout && (
              // Pointer-only affordance; Shift+arrows resize from the keyboard.
              <div
                className="tauler-resize"
                title="Drag to resize (Shift+arrows)"
                onPointerDown={(e) => start(e, stored, "resize")}
              />
            )}
          </WidgetFrame>
        );
      })}
      {items.length === 0 && (
        <div className="tauler-canvas-empty">{emptyCanvas ?? "Add a visual to start."}</div>
      )}
    </div>
  );
}
