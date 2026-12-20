// @vitest-environment jsdom
import { builtinWidgets, createDashboard, validateWidgetConfig, type Widget } from "@tauler/core";
import { createDataEngine, fromRows, memoryAdapter } from "@tauler/data";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DashboardViewer,
  DIMMED,
  resolveTheme,
  TABLE_VIRTUAL_FROM,
  TimelineRenderer,
} from "./index.js";
import { buildTimeline } from "./timeline.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 5, 15, 13, 30));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const widget: Widget = {
  type: "timeline",
  encoding: {
    label: { field: "name" },
    start: { field: "start" },
    end: { field: "end" },
    series: { field: "kind" },
  },
};
const plain: Widget = { ...widget, options: { today: false } };
const theme = resolveTheme({ mode: "light", labels: { empty: "(None)" } }, false);
const row = (name: unknown, start: unknown, end: unknown, kind: unknown = "a") => ({
  name,
  start,
  end,
  kind,
});
const build = (rows: Record<string, unknown>[], w = plain) =>
  buildTimeline(w, fromRows(rows), theme, new Date().setHours(0, 0, 0, 0));
const problems = (t: ReturnType<typeof build>) =>
  t.problems.map(({ text, labels }) => `${text(labels.length)}: ${labels.join(", ")}`);
/** A day as the reader's locale writes it. */
const day = (y: number, m: number, d: number) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(y, m - 1, d));

/** Render a timeline over `rows` in the viewer; returns the values its click sets. */
async function view(rows: Record<string, unknown>[], w: Partial<Widget> = {}, variable = "string") {
  const dash = createDashboard();
  const res = dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
    { type: "dataset.add", payload: { id: "d", source: "mem", query: { table: "t" } } },
    { type: "theme.update", payload: { labels: { empty: "(None)" } } },
    { type: "variable.add", payload: { id: "picked", type: variable } },
    { type: "widget.add", payload: { id: "w", ...widget, ...w, dataset: "d" } },
  ]);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  const provider = createDataEngine({
    adapters: [memoryAdapter],
    connections: () => ({ tables: { t: rows } }),
  });
  const picked: unknown[] = [];
  render(
    <DashboardViewer
      document={dash.document}
      provider={provider}
      onVariablesChange={(v) => picked.push(v.picked)}
    />,
  );
  await act(async () => {});
  return picked;
}
const bars = () =>
  [...document.querySelectorAll<HTMLElement>("tbody .tauler-timeline-bar")].map((b) => b.style);
const click = (channel: string) => ({ interactions: { click: { variable: "picked", channel } } });

describe("timeline", () => {
  it("validates its channels and options", () => {
    const check = (w: Partial<Widget>) =>
      validateWidgetConfig("w", { ...widget, dataset: "d", ...w }, builtinWidgets).map(
        (i) => i.code,
      );
    expect(check({ options: { today: false, tooltip: false, legend: { show: true } } })).toEqual(
      [],
    );
    expect(check({ encoding: { label: { field: "name" } } })).toEqual([
      "MISSING_CHANNEL",
      "MISSING_CHANNEL",
    ]);
    expect(check({ options: { onClick: "alert(1)" } })).toEqual(["INVALID_OPTION"]);
  });

  it("draws an end date to the end of its day", () => {
    const t = build([
      row("first", "2026-01-01", "2026-01-01"),
      row("rest", "2026-01-02", "2026-01-04"),
    ]);
    expect(t.items.map((i) => [i.left, i.width])).toEqual([
      [0, 25],
      [25, 75],
    ]);
  });

  it("reaches today and runs open-ended items past everything else", () => {
    const rows = [
      row("ended", "2026-01-01", "2026-06-14"),
      row("last day", "2026-01-01", "2026-06-15"),
      row("open", "2026-06-20", null),
      row("empty", "2026-06-20", ""),
    ];
    const t = build(rows, widget);
    const ends = t.items.map((i) => i.left + i.width);
    expect(ends[0]).toBeCloseTo(t.today ?? Number.NaN);
    expect(ends[1]).toBeGreaterThan(t.today ?? Number.NaN);
    expect(t.items.map((i) => i.open)).toEqual([false, false, true, true]);
    expect(ends.slice(2)).toEqual([100, 100]);
    expect(t.items[2]?.width).toBeGreaterThan(4);

    const past = [row("old", "2020-01-01", "2020-12-31")];
    expect(build(past, widget).today).toBeCloseTo(100);
    expect(build(past).today).toBeUndefined();
    expect(build(past).items[0]?.width).toBe(100);
  });

  it("reports rows it cannot draw, by reason", () => {
    const t = build([
      row("fine", "2026-01-01", "2026-01-31"),
      row("no start", null, "2026-01-31"),
      row("no dates", "", null),
      row("backwards", "2026-02-01", "2026-01-31"),
      row("text", "soon", null),
      row("30 Feb", "2026-01-01", "2026-02-30"),
      row("number", 2026, null),
      row("hour 25", "2026-01-01T25:00", null),
      row(null, "01/02/2026", null),
    ]);
    expect(t.items.map((i) => i.label)).toEqual(["fine"]);
    expect(problems(t)).toEqual([
      "2 rows without a start date: no start, no dates",
      "5 rows with a date that cannot be read: text, 30 Feb, number, hour 25, (None)",
      "1 row ends before it starts: backwards",
    ]);
    // The rows left out do not stretch the axis.
    expect(t.items[0]?.width).toBe(100);
  });

  it.each(["Pacific/Kiritimati", "America/Los_Angeles", "Asia/Kolkata", "UTC"])(
    "keeps calendar dates where they are in %s",
    (zone) => {
      vi.stubEnv("TZ", zone);
      const t = build([
        row("quarter", "2026-01-01", "2026-03-31"),
        row("midnight", "2026-03-31T00:00", "2026-03-31 23:59"),
        row("after", "2026-04-01", "2026-04-01"),
      ]);
      const [quarter, midnight, after] = t.items;
      if (!quarter || !midnight || !after) throw new Error("missing items");
      expect(t.dates(quarter)).toBe(`${day(2026, 1, 1)} – ${day(2026, 3, 31)}`);
      // A timestamp without a zone is local, so it falls inside the same day.
      expect(midnight.left).toBeLessThan(quarter.left + quarter.width);
      expect(after.left).toBeCloseTo(quarter.left + quarter.width);
      expect(after.left + after.width).toBeCloseTo(100);
    },
  );

  it("shows timestamps with a zone in the reader's", () => {
    vi.stubEnv("TZ", "America/New_York");
    const t = build([
      row("a", "2026-03-31T00:00:00Z", "2026-03-31T06:00:00+0200"),
      row("b", "2026-03-30", "2026-03-30"),
    ]);
    const [a, b] = t.items;
    expect(a && t.dates(a)).toContain(day(2026, 3, 30));
    // 20:00 to 24:00 on 30 March.
    expect((a?.left ?? 0) / (b?.width ?? 1)).toBeCloseTo(20 / 24);
    expect((a?.width ?? 0) / (b?.width ?? 1)).toBeCloseTo(4 / 24);
  });

  it.each([
    ["America/Santiago", "2026-09-06", "2026-09-07"],
    ["Africa/Cairo", "2026-04-24", "2026-04-25"],
  ])("ends a day that starts at 01:00 in %s at midnight", (zone, short, next) => {
    vi.stubEnv("TZ", zone);
    const t = build([row("a", short, short), row("b", next, next), row("c", next, short)]);
    const [a, b] = t.items;
    expect(new Date(`${short}T00:00`).getHours()).toBe(1);
    expect(a?.width).toBeCloseTo(b?.left ?? Number.NaN);
    expect(a?.width).toBeCloseTo((23 / 47) * 100);
    expect(problems(t)).toEqual(["1 row ends before it starts: c"]);
  });

  it("counts days across a clock change", () => {
    vi.stubEnv("TZ", "Europe/Madrid");
    const t = build([row("a", "2026-03-29", "2026-03-29"), row("b", "2026-03-30", "2026-03-30")]);
    // 29 March 2026 has 23 hours in Madrid.
    expect(t.items[0]?.width).toBeCloseTo((23 / 47) * 100);
    expect(t.items[1]?.left).toBeCloseTo((23 / 47) * 100);
  });

  it.each([
    ["2026-01-01T10:00", "2026-01-01T10:06"],
    ["2026-01-01", "2026-01-01"],
    ["2026-01-01", "2026-01-20"],
    ["2026-01-01", "2026-12-31"],
    ["1990-01-01", "2026-12-31"],
    ["0001-01-01", "9999-12-31"],
  ])("puts a few ticks between %s and %s", (start, end) => {
    const { ticks } = build([row("a", start, end)]);
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks.length).toBeLessThan(11);
    for (const { at, text } of ticks) {
      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThanOrEqual(100);
      expect(text).not.toBe("");
    }
  });

  it("draws one moment without dividing by zero", () => {
    const t = build([row("a", "2026-01-01T10:00", "2026-01-01T10:00")]);
    expect(t.items.map((i) => [i.left, i.width])).toEqual([[0, 0]]);
    expect(problems(t)).toEqual([]);
  });

  it("colours groups in the order of the data", () => {
    const rows = [
      row("x", null, null, "constructor"),
      row("constructor", "2026-01-01", null, "{b}"),
      row("{c}", "2026-01-01", null, null),
      row("", "2026-01-01", null, ""),
    ];
    const t = build(rows, { ...plain, options: { seriesColors: { "(None)": "#123456" } } });
    expect(t.groups).toEqual([
      { name: "constructor", color: theme.palette[0] },
      { name: "{b}", color: theme.palette[1] },
      { name: "(None)", color: "#123456" },
    ]);
    expect(t.items.map((i) => [i.label, i.group, i.color])).toEqual([
      ["constructor", "{b}", theme.palette[1]],
      ["{c}", "(None)", "#123456"],
      ["(None)", "(None)", "#123456"],
    ]);
  });

  it("reads as a table, with a legend, the today line and a tooltip with both dates", async () => {
    await view([
      row("Lease", "2026-01-01", "2026-03-31", "Office"),
      row("<b>Cleaning</b>", "2026-01-01", null, "Services"),
      row("Late", null, null, "Services"),
    ]);
    const dates = `${day(2026, 1, 1)} – ${day(2026, 3, 31)}`;
    const lease = screen.getByRole("row", { name: `Lease ${dates}, Office` });
    expect(screen.getByRole("rowheader", { name: "<b>Cleaning</b>" })).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Office",
      "Services",
      "Late",
    ]);
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("No end date")).toBeTruthy();
    expect(screen.getByText("1 row without a start date")).toBeTruthy();
    expect(bars()).toHaveLength(2);

    const tip = () => document.querySelector(".tauler-timeline-tip");
    fireEvent.mouseEnter(lease);
    expect(tip()?.textContent).toBe(`LeaseOffice${dates}`);
    fireEvent.mouseLeave(lease);
    expect(tip()).toBeNull();
  });

  it("leaves out what the options turn off", async () => {
    await view([row("a", "2026-01-01", null), row("b", "2026-01-01", null, "b")], {
      options: { today: false, tooltip: false, legend: { show: false } },
    });
    fireEvent.mouseEnter(screen.getByRole("row", { name: /^a / }));
    expect(document.querySelector(".tauler-timeline-tip, .tauler-timeline-legend")).toBeNull();
    expect(screen.queryByText("Today")).toBeNull();
    expect(screen.queryByText("No end date")).toBeNull();
  });

  it("sets the raw value of a clicked row or name and dims the rest", async () => {
    const picked = await view(
      [row(7, "2026-01-01", null), row(8, "2026-01-01", "2026-02-01")],
      click("label"),
      "number",
    );
    expect(bars().map((b) => b.opacity)).toEqual(["", ""]);
    const seven = screen.getByRole("row", { name: /^7 / });
    fireEvent.click(seven);
    expect(picked.at(-1)).toBe(7);
    expect(seven.getAttribute("aria-selected")).toBe("true");
    expect(bars().map((b) => b.opacity)).toEqual(["", String(DIMMED)]);
    // The bar itself, not only the name.
    fireEvent.click(document.querySelectorAll("tbody .tauler-timeline-bar")[1] as Element);
    expect(picked.at(-1)).toBe(8);
    fireEvent.click(screen.getByRole("row", { name: /^8 / }));
    expect(picked.at(-1)).toBeNull();
  });

  it("shows the dates of the row with the keyboard focus until Escape", async () => {
    await view([row("x", "2026-01-01", null)], click("label"));
    const tip = () => document.querySelector(".tauler-timeline-tip");
    const focused = screen.getByRole("row", { name: /^x / });
    act(() => focused.focus());
    expect(tip()?.textContent).toContain(day(2026, 1, 1));
    fireEvent.scroll(document.querySelector(".tauler-table-wrap") as Element);
    expect(tip()).toBeTruthy();
    fireEvent.keyDown(focused, { key: "Escape" });
    expect(tip()).toBeNull();
  });

  it("selects every row of a clicked group", async () => {
    const picked = await view(
      [
        row("x", "2026-01-01", null, "a"),
        row("y", "2026-01-01", null, "b"),
        row("z", "2026-01-01", null, "a"),
      ],
      click("series"),
    );
    fireEvent.click(screen.getByRole("row", { name: /^z / }));
    expect(picked.at(-1)).toBe("a");
    expect(bars().map((b) => b.opacity)).toEqual(["", String(DIMMED), ""]);
  });

  it("has nothing to select without a click interaction", async () => {
    await view([row("x", "2026-01-01", null)]);
    const x = screen.getByRole("row", { name: /^x / });
    expect(x.hasAttribute("aria-selected")).toBe(false);
    fireEvent.keyDown(x, { key: "Enter" });
    expect(x.hasAttribute("aria-selected")).toBe(false);
  });

  it("keeps a tooltip's dates when the data changes under it", () => {
    const props = { id: "w", widget, theme };
    const { rerender } = render(
      <TimelineRenderer {...props} frame={fromRows([row("old", "2026-01-01", "2026-01-31")])} />,
    );
    fireEvent.mouseEnter(screen.getByRole("row", { name: /^old / }));
    rerender(
      <TimelineRenderer {...props} frame={fromRows([row("new", "2020-05-05", "2020-06-06")])} />,
    );
    fireEvent.scroll(document.querySelector(".tauler-table-wrap") as Element);
    expect(document.querySelector(".tauler-timeline-tip")?.textContent).toBe(
      `olda${day(2026, 1, 1)} – ${day(2026, 1, 31)}`,
    );
  });

  describe("with thousands of rows", () => {
    const many = Array.from({ length: 5000 }, (_, i) => row(`Item ${i}`, "2026-01-01", null));
    const focused = () => document.activeElement?.querySelector("th")?.textContent;
    const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });
    /** jsdom keeps scrollTop, but does not say that it scrolled. */
    const scroll = (to: number) => {
      const wrap = document.querySelector(".tauler-table-wrap") as HTMLElement;
      wrap.scrollTop = to;
      fireEvent.scroll(wrap);
    };
    const tabStops = () => document.querySelectorAll('tbody tr[tabindex="0"]');

    it("renders only the rows in view", async () => {
      await view(many);
      expect(screen.getByRole("grid").getAttribute("aria-rowcount")).toBe("5001");
      expect(bars().length).toBeGreaterThan(10);
      expect(bars().length).toBeLessThan(TABLE_VIRTUAL_FROM);
      scroll(28 * 2000);
      expect(screen.getByRole("row", { name: /^Item 2000 / })).toBeTruthy();
      expect(bars().length).toBeLessThan(TABLE_VIRTUAL_FROM);
    });

    it("scrolls to a row by the height rows have now", async () => {
      await view(many);
      act(() => (tabStops()[0] as HTMLElement).focus());
      let height = 35;
      const now = vi
        .spyOn(HTMLElement.prototype, "offsetHeight", "get")
        .mockImplementation(() => height);
      // Where the space above the last rows ends when the row is scrolled to.
      const above: number[] = [];
      HTMLElement.prototype.scrollIntoView = () => {
        const spaces = document.querySelectorAll<HTMLElement>("tbody tr[aria-hidden] td");
        above.push([...spaces].reduce((sum, td) => sum + Number.parseFloat(td.style.height), 0));
      };
      try {
        press("End");
        const drawn = bars().length;
        expect(above).toEqual([(5000 - drawn) * 35]);
        height = 42;
        press("End");
        expect(above[1]).toBe((5000 - bars().length) * 42);
      } finally {
        now.mockRestore();
        Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
      }
    });

    it("is one Tab stop, which the arrow keys move", async () => {
      const picked = await view(many, click("label"));
      expect(tabStops()).toHaveLength(1);
      act(() => (tabStops()[0] as HTMLElement).focus());
      press("ArrowUp");
      expect(focused()).toBe("Item 0");
      press("ArrowDown");
      press("ArrowDown");
      expect(focused()).toBe("Item 2");
      press("End");
      expect(focused()).toBe("Item 4999");
      expect(document.activeElement?.getAttribute("aria-rowindex")).toBe("5001");
      press("ArrowDown");
      expect(focused()).toBe("Item 4999");
      press("PageUp");
      expect(Number(focused()?.slice(5))).toBeLessThan(4999);
      press("Home");
      expect(focused()).toBe("Item 0");
      press("ArrowDown");
      press(" ");
      expect(picked.at(-1)).toBe("Item 1");
      expect(tabStops()).toHaveLength(1);
    });

    it("moves on from the focused row when the data changed above it", () => {
      const props = { id: "w", widget, theme };
      const { rerender } = render(<TimelineRenderer {...props} frame={fromRows(many)} />);
      act(() => (tabStops()[0] as HTMLElement).focus());
      press("ArrowDown");
      press("ArrowDown");
      const undated = [row("Item 0", null, null), ...many.slice(1)];
      rerender(<TimelineRenderer {...props} frame={fromRows(undated)} />);
      expect(focused()).toBe("Item 2");
      press("ArrowDown");
      expect(focused()).toBe("Item 3");
    });

    it("does not take the focus back after a move", async () => {
      await view(many);
      const other = document.body.appendChild(document.createElement("button"));
      act(() => (tabStops()[0] as HTMLElement).focus());
      press("End");
      act(() => other.focus());
      scroll(28 * 4990);
      expect(document.activeElement).toBe(other);
      other.remove();
    });

    it("keeps the focused row when it is scrolled out of view", async () => {
      await view(many);
      act(() => (tabStops()[0] as HTMLElement).focus());
      press("ArrowDown");
      scroll(28 * 3000);
      expect(screen.getByRole("row", { name: /^Item 3000 / })).toBeTruthy();
      expect(focused()).toBe("Item 1");
      press("ArrowDown");
      expect(focused()).toBe("Item 2");
    });
  });

  it("says so when there is no data, no usable date or a field is missing", async () => {
    await view([]);
    expect(screen.getByText(/No data|Invalid field/)).toBeTruthy();
    cleanup();
    await view([row("x", null, null)]);
    expect(screen.getByText("No row has dates to show")).toBeTruthy();
    expect(screen.getByText("1 row without a start date")).toBeTruthy();
    cleanup();
    await view([{ name: "x", start: "2026-01-01", kind: "a" }]);
    expect(screen.getByText("Invalid field")).toBeTruthy();
  });
});
