import type { MapData } from "./maps.js";

type Arcs = readonly (Arcs | number)[];

/** The built-in map: TopoJSON arcs, where countries share their borders, at half GeoJSON's size. */
export interface WorldTopology {
  transform: { scale: [number, number]; translate: [number, number] };
  /** Points as steps from the one before, in whole units of `transform`. */
  arcs: [number, number][][];
  geometries: { type: "Polygon" | "MultiPolygon"; arcs: Arcs; name: string; aliases: string[] }[];
}

export function decodeTopology({ transform, arcs, geometries }: WorldTopology): MapData {
  const { scale, translate } = transform;
  const lines = arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
    });
  });
  /** A ring lists its arcs; `~i` is arc `i` backwards. Arcs repeat the point they join at. */
  const ring = (indexes: readonly number[]) =>
    indexes.flatMap((i, n) => {
      const line = i < 0 ? [...(lines[~i] ?? [])].reverse() : (lines[i] ?? []);
      return n ? line.slice(1) : line;
    });
  const coordinates = (nested: Arcs): unknown[] =>
    typeof nested[0] === "number"
      ? ring(nested as readonly number[])
      : nested.map((inner) => coordinates(inner as Arcs));
  return {
    type: "FeatureCollection",
    features: geometries.map(({ type, arcs, name, aliases }) => ({
      type: "Feature",
      properties: { name, aliases },
      geometry: { type, coordinates: coordinates(arcs) },
    })),
  };
}
