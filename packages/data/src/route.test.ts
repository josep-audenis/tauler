import { createDashboard } from "@tauler/core";
import { describe, expect, it } from "vitest";
import { createDataEngine, type DatasetProvider, memoryAdapter, routeProviders } from "./index.js";

describe("routeProviders", () => {
  const doc = (() => {
    const dash = createDashboard({ title: "Routes" });
    dash.transaction([
      { type: "source.add", payload: { id: "file", adapter: "memory", connectionRef: "file:a" } },
      { type: "source.add", payload: { id: "db", adapter: "memory", connectionRef: "warehouse" } },
      { type: "dataset.add", payload: { id: "local", source: "file", query: { table: "t" } } },
      { type: "dataset.add", payload: { id: "remote", source: "db", query: { table: "t" } } },
    ]);
    return dash.document;
  })();
  const engine = (rows: number) =>
    createDataEngine({
      adapters: [memoryAdapter],
      connections: () => ({ tables: { t: Array.from({ length: rows }, (_, i) => ({ i })) } }),
    });

  it("runs and describes each source on the provider chosen for it", async () => {
    const seen: string[] = [];
    const route = routeProviders((source) => {
      seen.push(source?.connectionRef ?? "none");
      return source?.connectionRef?.startsWith("file:") ? engine(1) : engine(2);
    });
    const local = await route.runDataset(doc, "local");
    const remote = await route.runDataset(doc, "remote");
    expect([local.ok && local.frame.rowCount, remote.ok && remote.frame.rowCount]).toEqual([1, 2]);
    const described = await route.describeSource(doc, "db");
    expect(described.ok && described.description.collections[0]?.rowCount).toBe(2);
    expect(seen).toEqual(["file:a", "warehouse", "warehouse"]);
  });

  it("reports sources whose provider cannot describe them", async () => {
    const runOnly: DatasetProvider = { runDataset: engine(1).runDataset };
    const result = await routeProviders(() => runOnly).describeSource(doc, "db");
    expect(result.ok ? "" : result.errors[0]?.code).toBe("DISCOVERY_NOT_SUPPORTED");
  });
});
