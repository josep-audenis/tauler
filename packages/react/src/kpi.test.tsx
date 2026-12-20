// @vitest-environment jsdom
import type { Widget } from "@tauler/core";
import { fromRows } from "@tauler/data";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatNumber, KpiRenderer, periodWindows, resolveTheme, TableRenderer } from "./index.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const theme = resolveTheme(undefined, false);
const digits = (s: string | null | undefined) => (s ?? "").replace(/[^\d.,]/g, "");

describe("number formats", () => {
  it("shortens currency and formats dates in the reader's locale", () => {
    // Locale-dependent: "$1.2M" in English, "1,2 M US$" in Spanish.
    const short = formatNumber(1_234_000, {
      style: "currency",
      currency: "USD",
      compact: true,
    });
    expect(short).toMatch(/1[.,]23?\s?M/);
    expect(short).toMatch(/\$/);
    const [euros, dollars] = ["EUR", "USD"].map((currency) =>
      formatNumber(5, { style: "currency", currency }),
    );
    expect([euros, dollars]).toEqual([expect.stringContaining("€"), expect.stringContaining("$")]);
    const date = formatNumber("2026-03-05", { style: "date" });
    expect(date).toMatch(/2026/);
    expect(date).not.toBe("2026-03-05");
    expect(formatNumber("not a date", { style: "date" })).toBe("not a date");
  });
});

describe("periodWindows", () => {
  it("compares this period so far with the same days of the previous one", () => {
    const today = new Date(2026, 4, 15); // 15 May
    expect(periodWindows("month", today)).toEqual({
      current: ["2026-05-01", "2026-05-16"],
      previous: ["2026-04-01", "2026-04-16"],
    });
    expect(periodWindows("quarter", today).previous).toEqual(["2026-01-01", "2026-02-15"]);
    expect(periodWindows("year", today).previous).toEqual(["2025-01-01", "2025-05-16"]);
    // 31 March: the previous window stops at the end of February.
    expect(periodWindows("month", new Date(2026, 2, 31)).previous).toEqual([
      "2026-02-01",
      "2026-03-01",
    ]);
  });
});

describe("KPI comparison", () => {
  it("shows this period and the change from the same span last period", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 4, 15, 12));
    const frame = fromRows([
      { signed: "2026-05-02", value: 30 },
      { signed: "2026-05-10", value: 20 },
      { signed: "2026-04-03", value: 40 },
      { signed: "2026-04-28", value: 999 }, // after 15 April: not part of the comparison
      { signed: "2025-05-03", value: 7 },
    ]);
    const widget = {
      type: "kpi",
      encoding: { value: { field: "value" }, date: { field: "signed" } },
      options: { comparison: { period: "month", target: 100, higherIsBetter: true } },
    } as unknown as Widget;
    const { container } = render(
      <KpiRenderer id="k" widget={widget} frame={frame} theme={theme} />,
    );
    expect(container.querySelector(".tauler-kpi-value")?.textContent).toBe("50");
    const [vsLast, vsTarget] = [...container.querySelectorAll(".tauler-kpi-change")];
    expect(vsLast?.textContent).toMatch(/^▲ 25(\.|,)0\s?% vs last month$/);
    expect(vsLast?.className).toContain("tauler-good");
    expect(vsTarget?.textContent).toMatch(/^▼ 50(\.|,)0\s?% vs target$/);
    expect(vsTarget?.className).toContain("tauler-bad");
  });
});

describe("table column formats", () => {
  it("format each column on its own", () => {
    const frame = fromRows([{ day: "2026-03-05", share: 0.25, amount: 1500 }]);
    const widget = {
      type: "table",
      options: {
        numberFormat: { decimals: 0 },
        columnFormats: { day: { style: "date" }, share: { style: "percent" } },
      },
    } as unknown as Widget;
    render(<TableRenderer id="t" widget={widget} frame={frame} theme={theme} />);
    const cells = screen.getAllByRole("cell").map((c) => c.textContent);
    expect(cells[0]).toMatch(/2026/);
    expect(cells[0]).not.toBe("2026-03-05");
    expect(cells[1]).toMatch(/25\s?%/);
    expect(digits(cells[2])).toMatch(/^1[.,]?500$/);
  });
});

function show(rows: { day: string; value: number }[]) {
  return render(
    <KpiRenderer
      id="orders"
      frame={fromRows(rows)}
      theme={resolveTheme(undefined, false)}
      widget={{
        type: "kpi",
        title: "Orders",
        encoding: { value: { field: "value" }, date: { field: "day" } },
      }}
    />,
  );
}

it("groups dates chronologically and inspects a bucket without changing the KPI", () => {
  const root = show([
    { day: "2026-02-01", value: 10 },
    { day: "2026-01-01", value: 2 },
    { day: "2026-01-01", value: 3 },
  ]);
  const slider = screen.getByRole("slider", { name: "Orders trend by date" });
  expect(slider.getAttribute("aria-valuetext")).toBe("2026-02-01 · 10");
  fireEvent.change(slider, { target: { value: "0" } });
  expect(slider.getAttribute("aria-valuetext")).toBe("2026-01-01 · 5");
  expect(root.container.querySelector(".tauler-kpi-value")?.textContent).toBe("15");
  fireEvent.blur(slider);
  expect(root.container.querySelector(".tauler-trend-tip")).toBeNull();
});

it("coarsens long histories by month using the KPI aggregation", () => {
  const rows = Array.from({ length: 122 }, (_, i) => ({
    day: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
    value: 1,
  }));
  show(rows);
  const trend = screen.getByRole("slider");
  expect(trend.getAttribute("max")).toBe("4");
  expect(trend.getAttribute("aria-valuetext")).toBe("2026-05 · 2");
});

it("skips trends for single dates and invalid date strings", () => {
  show([
    { day: "2026-01-01", value: 3 },
    { day: "missing", value: 2 },
  ]);
  expect(screen.queryByRole("slider")).toBeNull();
  expect(screen.getByText("5")).toBeTruthy();
});
