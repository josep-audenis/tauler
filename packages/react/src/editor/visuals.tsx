import type { WidgetDefinition, WidgetRegistry } from "@tauler/core";
import type { ReactNode } from "react";
import { VISUAL_MIME } from "./drag.js";
import { VisualIcon } from "./VisualIcon.js";

/** What people look for a visual by, most used first. */
const FAMILIES: readonly (readonly [string, readonly string[]])[] = [
  ["Basics", ["kpi", "gauge", "table", "matrix", "slicer", "text"]],
  ["Compare", ["bar-chart", "combo-chart", "waterfall-chart", "funnel-chart", "radar-chart"]],
  ["Over time", ["line-chart", "area-chart", "candlestick-chart", "timeline"]],
  ["Parts of a whole", ["pie-chart", "treemap", "sunburst", "sankey"]],
  ["Distribution", ["scatter-chart", "histogram", "box-plot", "heatmap"]],
  ["Maps", ["region-map", "pin-map"]],
];

/** The registry's visuals by family; those of the host's own come last. */
export function visualFamilies(widgets: WidgetRegistry): [string, WidgetDefinition[]][] {
  const known = new Set(FAMILIES.flatMap(([, types]) => types));
  return [
    ...FAMILIES.map(([name, types]): [string, WidgetDefinition[]] => [
      name,
      types.flatMap((type) => widgets.get(type) ?? []),
    ]),
    ["More", [...widgets.values()].filter((def) => !known.has(def.type))] as [
      string,
      WidgetDefinition[],
    ],
  ].filter(([, defs]) => defs.length > 0);
}

/** Beside its picture, "Bar" says as much as "Bar chart". */
export const visualName = (def: WidgetDefinition) =>
  def.displayName.replace(/ (chart|diagram|card|box)$/, "");

export type RenderVisualLabel = ((type: string, displayName: string) => ReactNode) | undefined;

/** A visual's picture over its name. With `draggable`, it can also be dropped on the canvas. */
export function VisualButton({
  def,
  renderVisualLabel,
  onPick,
  draggable = false,
  pressed,
}: {
  def: WidgetDefinition;
  renderVisualLabel?: RenderVisualLabel;
  onPick: (type: string) => void;
  draggable?: boolean;
  pressed?: boolean | undefined;
}) {
  return (
    <button
      type="button"
      className="tauler-visual"
      aria-label={def.displayName}
      aria-pressed={pressed}
      title={`${def.description}${draggable ? " Click to add, or drag onto the canvas." : ""}`}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData(VISUAL_MIME, def.type);
        e.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => onPick(def.type)}
    >
      {renderVisualLabel?.(def.type, def.displayName) ?? (
        <>
          <VisualIcon type={def.type} />
          <span>{visualName(def)}</span>
        </>
      )}
    </button>
  );
}

/** Every visual under the name of its family. */
export function VisualGallery({
  widgets,
  current,
  ...button
}: {
  widgets: WidgetRegistry;
  /** Type shown as chosen. */
  current?: string | undefined;
  renderVisualLabel?: RenderVisualLabel;
  onPick: (type: string) => void;
  draggable?: boolean;
}) {
  return (
    <div className="tauler-gallery">
      {visualFamilies(widgets).map(([name, defs]) => (
        <section key={name} aria-label={name}>
          <h3 className="tauler-panel-title">{name}</h3>
          <div className="tauler-gallery-tiles">
            {defs.map((def) => (
              <VisualButton
                key={def.type}
                def={def}
                pressed={current === undefined ? undefined : current === def.type}
                {...button}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
