import {
  bindingName,
  type Dashboard,
  datasetInputs,
  pageOf,
  validateReferences,
} from "@tauler/core";

/**
 * A compact overview of a document for people and agents: what exists, what depends on what, and
 * any warnings. Holds no connection details beyond the logical `connectionRef` names.
 */
export function inspectDashboard(dashboard: Dashboard) {
  const doc = dashboard.document;
  return {
    id: doc.id,
    title: doc.metadata.title,
    ...(doc.metadata.description ? { description: doc.metadata.description } : {}),
    grid: { columns: doc.layout.columns, rowHeight: doc.layout.rowHeight },
    pages: doc.pages ?? [],
    variables: doc.variables ?? {},
    sources: doc.sources,
    datasets: Object.fromEntries(
      Object.entries(doc.datasets).map(([id, d]) => [
        id,
        {
          source: d.source,
          // Including those of joined datasets: what reruns it.
          variables: datasetInputs(doc, id).variables,
          joins: datasetInputs(doc, id).datasets,
          transforms: d.transforms?.length ?? 0,
          usedBy: Object.keys(doc.widgets).filter((w) => doc.widgets[w]?.dataset === id),
        },
      ]),
    ),
    widgets: Object.fromEntries(
      doc.layout.items.map((item) => {
        const w = doc.widgets[item.widgetId];
        return [
          item.widgetId,
          {
            type: w?.type,
            ...(w?.title ? { title: w.title } : {}),
            ...(w?.dataset ? { dataset: w.dataset } : {}),
            ...(w?.encoding
              ? {
                  fields: Object.fromEntries(
                    Object.entries(w.encoding).map(([channel, c]) => [
                      channel,
                      bindingName(c.field, c),
                    ]),
                  ),
                }
              : {}),
            ...(pageOf(doc, item) ? { page: pageOf(doc, item) } : {}),
            position: { x: item.x, y: item.y, w: item.w, h: item.h },
          },
        ];
      }),
    ),
    warnings: validateReferences(doc, dashboard.widgets).filter((i) => i.severity === "warning"),
  };
}
