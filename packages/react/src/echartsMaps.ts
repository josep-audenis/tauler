import { MapChart } from "echarts/charts";
import { registerMap as register, use } from "echarts/core";
import { LabelLayout } from "echarts/features";
import type { MapData } from "./maps.js";

let registered = false;

/** Register a map, and on first use what only maps use, kept out of the main chart chunk. */
export function registerMap(id: string, data: MapData): void {
  if (!registered) {
    use([MapChart, LabelLayout]);
    registered = true;
  }
  register(id, data as Parameters<typeof register>[1]);
}
