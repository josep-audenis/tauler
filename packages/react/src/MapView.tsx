import type { ECharts } from "echarts/core";
import { type PointerEvent, type ReactNode, useMemo, useRef, useState } from "react";
import { type ChartClick, EChart } from "./EChart.js";
import type { LoadedMap } from "./maps.js";

const MAX_ZOOM = 32;
/** Places listed for screen readers before "N more". */
const PLACES_SHOWN = 50;

const PANS = [
  ["←", "Move left", -1, 0],
  ["↑", "Move up", 0, 1],
  ["↓", "Move down", 0, -1],
  ["→", "Move right", 1, 0],
] as const;

interface MapOption {
  tooltip: { valueFormatter: (value: unknown) => string };
  series: {
    name: string;
    data: { name: string; value: number | null | (number | null)[]; channels?: object }[];
  }[];
}

/** The places of a map that have data, as text, largest first. */
function describePlaces(option: Record<string, unknown>): string[] {
  const { series, tooltip } = option as unknown as MapOption;
  return series
    .flatMap(({ name: group, data }) =>
      data
        .filter((place) => place.channels)
        .map(({ name, value }) =>
          // A pin is [longitude, latitude, size], in a series of its colour.
          Array.isArray(value)
            ? { name: [name, group].filter(Boolean).join(", "), value: value[2] }
            : { name, value },
        ),
    )
    .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || 0)
    .map(({ name, value }) =>
      value === undefined ? name : `${name}: ${tooltip.valueFormatter(value)}`,
    );
}

/**
 * A map with zoom and pan. The wheel and touch always scroll the page: the map zooms with buttons,
 * and moves with buttons or, once zoomed in, by dragging with a mouse.
 */
export function MapView({
  option,
  map,
  dark,
  onClick,
  notes,
}: {
  option: Record<string, unknown>;
  map: LoadedMap;
  dark: boolean;
  onClick?: ((point: ChartClick) => void) | undefined;
  notes: ReactNode;
}) {
  const [west, south, east, north] = map.bounds;
  const [view, setView] = useState({ zoom: 1, lon: (west + east) / 2, lat: (south + north) / 2 });
  const chart = useRef<ECharts | null>(null);
  // Where ECharts keeps the map: pins lie on a `geo` component, regions are a series.
  const host = option.geo ? "geo" : "series";

  const shown = useMemo(() => {
    if (view.zoom === 1) return option;
    const at = { zoom: view.zoom, center: [view.lon, view.lat] };
    if (host === "geo") return { ...option, geo: { ...(option.geo as object), ...at } };
    return { ...option, series: (option.series as object[]).map((s) => ({ ...s, ...at })) };
  }, [option, host, view]);

  const moveTo = (lon: number, lat: number) =>
    setView((v) => ({
      ...v,
      lon: Math.min(Math.max(lon, west), east),
      lat: Math.min(Math.max(lat, south), north),
    }));
  const zoomBy = (factor: number) =>
    setView((v) => {
      const zoom = Math.min(Math.max(v.zoom * factor, 1), MAX_ZOOM);
      // All of the map shows again: put it back in the middle.
      return zoom === 1
        ? { zoom, lon: (west + east) / 2, lat: (south + north) / 2 }
        : { ...v, zoom };
    });

  function drag(e: PointerEvent) {
    if (e.pointerType !== "mouse" || e.button !== 0 || view.zoom === 1) return;
    // The editor would move the widget.
    e.stopPropagation();
    let { clientX: x, clientY: y } = e;
    let moved = false;
    const onMove = (m: globalThis.PointerEvent) => {
      const by = { dx: m.clientX - x, dy: m.clientY - y };
      chart.current?.dispatchAction({
        type: "geoRoam",
        componentType: host,
        [`${host}Index`]: 0,
        ...by,
      });
      x = m.clientX;
      y = m.clientY;
      moved = true;
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      if (!moved) return;
      const [at] = (chart.current?.getOption()[host] ?? []) as { center?: [number, number] }[];
      if (at?.center) moveTo(...at.center);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  }

  const places = useMemo(() => describePlaces(option), [option]);
  return (
    <div className="tauler-map">
      {/* Mouse only: the buttons below do the same. */}
      <div
        className="tauler-map-drag"
        onPointerDown={drag}
        data-zoomed={view.zoom > 1 || undefined}
      >
        <EChart
          option={shown}
          dark={dark}
          instance={chart}
          label={`Map, ${places.length} ${places.length === 1 ? "place" : "places"} with data`}
          onClick={onClick}
        />
      </div>
      <ul className="tauler-hidden">
        {places.slice(0, PLACES_SHOWN).map((text, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two places may read the same, and the list has no state.
          <li key={i}>{text}</li>
        ))}
        {places.length > PLACES_SHOWN && <li>{places.length - PLACES_SHOWN} more</li>}
      </ul>
      <div className="tauler-map-foot">
        <div className="tauler-map-notes">{notes}</div>
        <fieldset className="tauler-map-buttons" aria-label="Map view">
          {view.zoom > 1 &&
            PANS.map(([arrow, name, x, y]) => (
              <button
                key={name}
                type="button"
                aria-label={name}
                title={name}
                onClick={() =>
                  // A quarter of what shows.
                  moveTo(
                    view.lon + (x * (east - west)) / view.zoom / 4,
                    view.lat + (y * (north - south)) / view.zoom / 4,
                  )
                }
              >
                {arrow}
              </button>
            ))}
          {/* Not `disabled`: that would drop the keyboard focus. */}
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            aria-disabled={view.zoom === 1}
            onClick={() => zoomBy(1 / 2)}
          >
            −
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            aria-disabled={view.zoom === MAX_ZOOM}
            onClick={() => zoomBy(2)}
          >
            +
          </button>
        </fieldset>
      </div>
    </div>
  );
}
