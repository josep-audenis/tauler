// @vitest-environment jsdom
import type { Widget } from "@tauler/core";
import { fromRows } from "@tauler/data";
import { cleanup, render, waitFor } from "@testing-library/react";
import type { ECharts } from "echarts/core";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cartesianOption, EChart, resolveTheme } from "./index.js";

beforeAll(async () => {
  // The first chart loads ECharts, which can take seconds: not on the time limit of some test.
  await import("./echartsRuntime.js");
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}, 60_000);
afterEach(cleanup);

interface Shown {
  animation: boolean;
  legend: [{ selected: Record<string, boolean>; left: unknown; top: unknown }];
  xAxis: [{ name?: string }];
  series: { stack?: string; areaStyle?: unknown; data: unknown[] }[];
}

const theme = resolveTheme(undefined, false);
const sales = (north: number) =>
  fromRows([
    { month: "Jan", region: "North", revenue: north },
    { month: "Jan", region: "South", revenue: 5 },
  ]);
const line = (options: NonNullable<Widget["options"]>): Widget => ({
  type: "line-chart",
  encoding: { x: { field: "month" }, y: { field: "revenue" }, series: { field: "region" } },
  options,
});

async function show(widget: Widget) {
  const instance = { current: null as ECharts | null };
  const chart = (w: Widget, north: number) => (
    <EChart
      option={cartesianOption("line", w, sales(north), theme)}
      dark={false}
      source={w}
      instance={instance}
    />
  );
  const { rerender } = render(chart(widget, 10));
  await waitFor(() => expect(instance.current).toBeTruthy(), { timeout: 10_000 });
  return {
    update: (w: Widget, north: number) => rerender(chart(w, north)),
    hide: (name: string) => instance.current?.dispatchAction({ type: "legendUnSelect", name }),
    shown: () => instance.current?.getOption() as unknown as Shown,
  };
}

describe("updating a chart", () => {
  it("keeps what was hidden in the legend when only the data changes", async () => {
    const widget = line({});
    const { update, hide, shown } = await show(widget);
    hide("South");
    update(widget, 20);
    expect(shown().series[0]?.data).toEqual([20]);
    expect(shown().legend[0].selected).toMatchObject({ South: false });
    expect(shown().animation).toBe(true);
  });

  it("drops the settings an edited widget no longer has, without an entrance", async () => {
    const { update, shown } = await show(
      line({
        xAxis: { title: "Month" },
        legend: { position: "left" },
        line: { stacked: true, area: true },
      }),
    );
    expect(shown().series[0]).toMatchObject({ stack: "total" });
    update(line({}), 10);
    expect(shown().xAxis[0].name).toBeFalsy();
    expect(shown().legend[0].left).not.toBe(0);
    expect(shown().series.map((s) => [s.stack, s.areaStyle])).toEqual([
      [undefined, undefined],
      [undefined, undefined],
    ]);
    expect(shown().animation).toBe(false);
  });
});
