/** A map's regions as GeoJSON polygons in longitude and latitude. */
export interface MapData {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: {
      /** Shown in tooltips, and matched with the data. */
      name: string;
      /** Other texts that mean this region, such as codes. */
      aliases?: string[];
    };
    geometry: { type: string; coordinates: unknown[] };
  }[];
}

/** Maps by the name documents use. Each loads when a widget first shows it, and only once. */
export type MapSources = Readonly<Record<string, () => Promise<MapData>>>;

/** Countries of the world, from Natural Earth. */
export const builtinMaps: MapSources = {
  world: async () => {
    const [{ decodeTopology }, { topology }] = await Promise.all([
      import("./worldMap.js"),
      import("./worldMapData.js"),
    ]);
    return decodeTopology(topology);
  },
};

export interface LoadedMap {
  /** The map's name in ECharts. */
  id: string;
  /** West, south, east and north ends of its regions, in degrees. */
  bounds: [number, number, number, number];
  /** Names of its regions. */
  regions: string[];
  /** Name of the region a data value means, or undefined. */
  region: (value: unknown) => string | undefined;
}

/** Case, accents, curly apostrophes, "&" and extra spaces make no difference. */
function matchKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘]/g, "'")
    .replace(/&/g, " and ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Finds regions by name, then by alias. An alias of two regions matches neither. */
export function regionMatcher(features: MapData["features"]): LoadedMap["region"] {
  const names = new Map(features.map(({ properties: { name } }) => [matchKey(name), name]));
  const aliases = new Map<string, string | undefined>();
  for (const { name, aliases: list } of features.map((f) => f.properties))
    for (const alias of list ?? []) {
      const key = matchKey(alias);
      aliases.set(key, aliases.has(key) && aliases.get(key) !== name ? undefined : name);
    }
  return (value) => {
    if (typeof value !== "string" && typeof value !== "number") return undefined;
    const key = matchKey(String(value));
    return names.get(key) ?? aliases.get(key);
  };
}

function mapBounds(features: MapData["features"]): LoadedMap["bounds"] {
  const bounds: LoadedMap["bounds"] = [180, 90, -180, -90];
  const visit = (at: unknown[]) => {
    const [x, y] = at;
    if (typeof x === "number" && typeof y === "number") {
      bounds[0] = Math.min(bounds[0], x);
      bounds[1] = Math.min(bounds[1], y);
      bounds[2] = Math.max(bounds[2], x);
      bounds[3] = Math.max(bounds[3], y);
    } else for (const inner of at) if (Array.isArray(inner)) visit(inner);
  };
  for (const { geometry } of features) visit(geometry?.coordinates ?? []);
  return bounds;
}

const loaded = new WeakMap<MapSources[string], Promise<LoadedMap>>();
let count = 0;

/** Load a map and the part of ECharts that draws it, once per source. A failed load can be retried. */
export function loadMap(source: MapSources[string]): Promise<LoadedMap> {
  let map = loaded.get(source);
  if (!map) {
    map = Promise.all([source(), import("./echartsMaps.js")]).then(([data, { registerMap }]) => {
      const features = data?.features;
      if (
        !Array.isArray(features) ||
        !features.every((f) => typeof f.properties?.name === "string")
      )
        throw new Error("It must be a GeoJSON FeatureCollection whose features have a name.");
      // ECharts maps are global, and it redraws parts of one called "china".
      const id = `tauler-map-${++count}`;
      registerMap(id, data);
      const regions = [...new Set(features.map((f) => f.properties.name))];
      return { id, bounds: mapBounds(features), regions, region: regionMatcher(features) };
    });
    map.catch(() => loaded.delete(source));
    loaded.set(source, map);
  }
  return map;
}
