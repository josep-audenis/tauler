// @vitest-environment jsdom
import type { JsonValue, Widget } from "@tauler/core";
import { fromRows } from "@tauler/data";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  cartesianOption,
  formatNumber,
  relativeRange,
  resolveTheme,
  SlicerRenderer,
  valueText,
} from "./index.js";

afterEach(cleanup);

const frame = fromRows([
  { region: "North", active: true, value: 10 },
  { region: "North", active: false, value: 20 },
  { region: "South", active: true, value: 5 },
  { region: null, active: null, value: 1 },
]);
const labels = { empty: "(none)", true: "Yes", false: "No" };
const theme = resolveTheme({ mode: "light", labels }, false);

function slicer(options: Record<string, unknown>, variables: Record<string, JsonValue> = {}) {
  const calls: [string, JsonValue][] = [];
  const widget = {
    type: "slicer",
    title: "Pick",
    encoding: { field: { field: options.field ?? "region" } },
    options: { variable: "v", ...options, field: undefined },
  } as unknown as Widget;
  render(
    <SlicerRenderer
      id="s"
      widget={widget}
      frame={frame}
      theme={theme}
      variables={variables}
      setVariable={(id, value) => calls.push([id, value])}
    />,
  );
  return calls;
}

describe("value labels", () => {
  it("name empty and true/false values everywhere text is shown", () => {
    expect(valueText(null, labels)).toBe("(none)");
    expect(valueText(true, labels)).toBe("Yes");
    expect(valueText(false)).toBe("false");
    expect(valueText(undefined)).toBe("(Blank)");
    expect(formatNumber(null)).toBe("—");
    expect(formatNumber(null, {}, labels)).toBe("(none)");
    const option = cartesianOption(
      "bar",
      { type: "bar-chart", encoding: { x: { field: "active" }, y: { field: "value" } } } as Widget,
      frame,
      theme,
    ) as { xAxis: { data: string[] } };
    expect(option.xAxis.data).toEqual(["Yes", "No", "(none)"]);
  });
});

describe("slicer", () => {
  it("shows labels and row counts, and sets raw values", () => {
    const calls = slicer({ field: "active", showCounts: true });
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "All",
      "No (1)",
      "Yes (2)",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Yes (2)" }));
    expect(calls).toEqual([["v", true]]);
  });

  it("sets a number range on blur, and clears it when emptied", () => {
    const calls = slicer(
      { field: "value", style: "number-range", endVariable: "max" },
      { v: 2, max: null },
    );
    const min = screen.getByLabelText("Pick: min") as HTMLInputElement;
    const max = screen.getByLabelText("Pick: max") as HTMLInputElement;
    expect(min.value).toBe("2");
    expect(max.placeholder).toBe("20");
    fireEvent.change(max, { target: { value: "15" } });
    fireEvent.blur(max);
    fireEvent.change(min, { target: { value: "" } });
    fireEvent.blur(min);
    expect(calls).toEqual([
      ["max", 15],
      ["v", null],
    ]);
  });

  it("offers relative date presets that set both ends", () => {
    const [from, to] = relativeRange("year-to-date");
    const calls = slicer({ style: "date-range", endVariable: "to", presets: true });
    const period = screen.getByLabelText("Pick: period") as HTMLSelectElement;
    expect(period.selectedOptions[0]?.textContent).toBe("All dates");
    fireEvent.change(period, { target: { value: "year-to-date" } });
    expect(calls).toEqual([
      ["v", from],
      ["to", to],
    ]);
    cleanup();
    slicer({ style: "date-range", endVariable: "to", presets: true }, { v: from, to });
    expect((screen.getByLabelText("Pick: period") as HTMLSelectElement).value).toBe("year-to-date");
  });
});

describe("relativeRange", () => {
  const today = new Date(2026, 4, 15); // 15 May 2026, local time
  it("ends today and starts where each period starts", () => {
    expect(relativeRange("last-7-days", today)).toEqual(["2026-05-09", "2026-05-15"]);
    expect(relativeRange("last-30-days", today)).toEqual(["2026-04-16", "2026-05-15"]);
    expect(relativeRange("month-to-date", today)[0]).toBe("2026-05-01");
    expect(relativeRange("quarter-to-date", today)[0]).toBe("2026-04-01");
    expect(relativeRange("year-to-date", today)[0]).toBe("2026-01-01");
    expect(relativeRange("last-12-months", today)[0]).toBe("2025-05-16");
    expect(relativeRange("last-7-days", new Date(2026, 2, 3))[0]).toBe("2026-02-25");
  });

  it("covers whole past periods, the current quarter and the days ahead", () => {
    expect(relativeRange("last-month", today)).toEqual(["2026-04-01", "2026-04-30"]);
    expect(relativeRange("last-quarter", today)).toEqual(["2026-01-01", "2026-03-31"]);
    expect(relativeRange("last-year", today)).toEqual(["2025-01-01", "2025-12-31"]);
    expect(relativeRange("this-quarter", today)).toEqual(["2026-04-01", "2026-06-30"]);
    expect(relativeRange("next-30-days", today)).toEqual(["2026-05-15", "2026-06-13"]);
    expect(relativeRange("next-90-days", today)).toEqual(["2026-05-15", "2026-08-12"]);
    const january = new Date(2026, 0, 31);
    expect(relativeRange("last-month", january)).toEqual(["2025-12-01", "2025-12-31"]);
    expect(relativeRange("last-quarter", january)).toEqual(["2025-10-01", "2025-12-31"]);
  });
});
