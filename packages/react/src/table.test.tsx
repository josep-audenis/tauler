// @vitest-environment jsdom
import { createDashboard } from "@tauler/core";
import { createDataEngine, memoryAdapter } from "@tauler/data";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DashboardViewer, TABLE_VIRTUAL_FROM } from "./index.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

describe("table", () => {
  function show(rows: number, options: Record<string, unknown> = {}) {
    const dash = createDashboard({ title: "Rows" });
    const res = dash.transaction([
      { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
      { type: "dataset.add", payload: { id: "big", source: "mem", query: { table: "big" } } },
      {
        type: "widget.add",
        payload: { id: "t", type: "table", title: "Rows", dataset: "big", options },
      },
    ]);
    if (!res.ok) throw new Error(JSON.stringify(res.errors));
    const provider = createDataEngine({
      adapters: [memoryAdapter],
      connections: () => ({
        tables: { big: Array.from({ length: rows }, (_, i) => ({ n: i })) },
      }),
    });
    return render(<DashboardViewer document={dash.document} provider={provider} />).container;
  }
  const rendered = (root: Element) => [...root.querySelectorAll("tbody tr:not(.tauler-spacer)")];

  it("renders every row of a small table, striped by row index", async () => {
    const root = show(5, { grid: { striped: true } });
    await act(async () => {});
    const rows = rendered(root);
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.classList.contains("tauler-stripe"))).toEqual([
      false,
      true,
      false,
      true,
      false,
    ]);
    expect(root.querySelector("table")?.hasAttribute("aria-rowcount")).toBe(false);
  });

  it("renders only the rows in view of a large table, and follows scrolling", async () => {
    const root = show(5000, { maxRows: 5000 });
    await act(async () => {});
    const table = root.querySelector("table");
    expect(table?.getAttribute("aria-rowcount")).toBe("5001");
    const first = rendered(root);
    expect(first.length).toBeGreaterThan(10);
    expect(first.length).toBeLessThan(TABLE_VIRTUAL_FROM);
    expect(first[0]?.getAttribute("aria-rowindex")).toBe("2");

    const wrap = root.querySelector(".tauler-table-wrap") as HTMLElement;
    Object.defineProperty(wrap, "scrollTop", { value: 28 * 2000, configurable: true });
    await act(async () => {
      wrap.dispatchEvent(new Event("scroll"));
    });
    const index = Number(rendered(root)[0]?.getAttribute("aria-rowindex"));
    expect(index).toBeGreaterThan(1900);
    expect(index).toBeLessThan(2002);
    // Digits only: numbers are formatted for the machine's locale ("1,990", "1990", "1.990").
    expect(rendered(root)[0]?.textContent?.replace(/\D/g, "")).toBe(String(index - 2));
  });

  it("sorts rendered rows locally, restores source order and keeps header state accessible", async () => {
    const root = show(4, { grid: { striped: true } });
    await act(async () => {});
    const header = root.querySelector("thead button") as HTMLButtonElement;
    const values = () => rendered(root).map((row) => row.textContent?.trim());

    expect(values()).toEqual(["0", "1", "2", "3"]);
    expect(header.getAttribute("aria-label")).toBe("Sort n ascending");
    expect(header.closest("th")?.getAttribute("aria-sort")).toBe("none");

    await act(async () => header.click());
    expect(values()).toEqual(["0", "1", "2", "3"]);
    expect(header.getAttribute("aria-label")).toBe("Sort n descending");
    expect(header.closest("th")?.getAttribute("aria-sort")).toBe("ascending");
    expect(header.querySelector(".tauler-sort-mark .tauler-sort-active")).toBeTruthy();

    await act(async () => header.click());
    expect(values()).toEqual(["3", "2", "1", "0"]);
    expect(header.getAttribute("aria-label")).toBe("Restore source order for n");
    expect(header.closest("th")?.getAttribute("aria-sort")).toBe("descending");

    await act(async () => header.click());
    expect(values()).toEqual(["0", "1", "2", "3"]);
    expect(header.closest("th")?.getAttribute("aria-sort")).toBe("none");
  });

  it("sorts the full loaded table before applying the visible row limit", async () => {
    const root = show(5, { maxRows: 2 });
    await act(async () => {});
    const header = root.querySelector("thead button") as HTMLButtonElement;
    await act(async () => header.click());
    await act(async () => header.click());
    expect(rendered(root).map((row) => row.textContent?.trim())).toEqual(["4", "3"]);
    expect(root.querySelector(".tauler-more")?.textContent).toContain("3 more rows");
  });
});
