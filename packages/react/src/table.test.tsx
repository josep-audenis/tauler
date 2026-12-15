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
});
