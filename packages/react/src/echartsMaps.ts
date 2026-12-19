import { MapChart } from "echarts/charts";
import { registerMap as register, use } from "echarts/core";
import type { MapData } from "./maps.js";

let registered = false;

/** Register a map, and on first use the chart type that draws it, kept out of the main chart chunk. */
export function registerMap(id: string, data: MapData): void {
  if (!registered) {
    use(MapChart);
    registered = true;
  }
  register(id, data as Parameters<typeof register>[1]);
}
