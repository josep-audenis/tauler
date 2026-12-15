import { type DashboardDocument, issue, type Source } from "@tauler/core";
import type { DatasetProvider } from "./engine.js";

/**
 * One provider over several: each dataset runs on the provider `choose` picks for its source,
 * e.g. local files in the browser and databases through a gateway. A join runs where its own
 * dataset's source goes, so it can only join datasets that provider can reach.
 */
export function routeProviders(
  choose: (source: Source | undefined, document: DashboardDocument) => DatasetProvider,
): Required<DatasetProvider> {
  return {
    runDataset(document, datasetId, options) {
      const source = document.sources[document.datasets[datasetId]?.source ?? ""];
      return choose(source, document).runDataset(document, datasetId, options);
    },
    async describeSource(document, sourceId, options) {
      const provider = choose(document.sources[sourceId], document);
      if (provider.describeSource) return provider.describeSource(document, sourceId, options);
      return {
        ok: false,
        errors: [
          issue(
            "DISCOVERY_NOT_SUPPORTED",
            `The provider for source "${sourceId}" cannot list its contents.`,
            "",
          ),
        ],
      };
    },
  };
}
