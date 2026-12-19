import { MapChart } from "echarts/charts";
import { registerMap as register, use } from "echarts/core";
import { LabelLayout } from "echarts/features";
import type { MapData } from "./maps.js";
import { safeText } from "./safeText.js";

let registered = false;

/** Register a map, and on first use what only maps use, kept out of the main chart chunk. */
export function registerMap(id: string, data: MapData): void {
  if (!registered) {
    use([MapChart, LabelLayout]);
    registered = true;
  }
  // Charts get region names this way too, and must match them.
  const features = data.features.map((f) => ({ ...f, properties: safeText(f.properties) }));
  register(id, { ...data, features } as Parameters<typeof register>[1]);
}
