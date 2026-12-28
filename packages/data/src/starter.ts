import { createDashboard, type DashboardDocument, friendlyId, type JsonValue } from "@tauler/core";
import type { SourceDescription } from "./adapter.js";

export interface StarterSource {
  adapter: string;
  connectionRef: string;
  /** What `describeSource`, or an adapter's `discover`, returned. */
  description: SourceDescription;
}

/**
 * A new document with the sources and one dataset per collection they contain, ready to add
 * visuals to in the editor or by an agent.
 */
export function starterDocument(
  init: { id?: string; title?: string; description?: string },
  sources: readonly StarterSource[],
): DashboardDocument {
  const dashboard = createDashboard(init);
  const sourceIds: string[] = [];
  const datasetIds: string[] = [];
  const take = (name: string, taken: string[]) => {
    const id = friendlyId(name, taken);
    taken.push(id);
    return id;
  };
  const result = dashboard.transaction(
    sources.flatMap(({ adapter, connectionRef, description }) => {
      const source = take(connectionRef, sourceIds);
      return [
        { type: "source.add", payload: { id: source, adapter, connectionRef } },
        ...description.collections.map(({ name, query }) => ({
          type: "dataset.add",
          payload: { id: take(name, datasetIds), source, query: query as JsonValue },
        })),
      ];
    }),
  );
  if (!result.ok) throw new Error(result.errors.map((e) => e.message).join(" "));
  return dashboard.document;
}
