import { type DashboardDocument, issue, type TaulerIssue, type VariableValues } from "@tauler/core";
import type { DatasetProvider, DatasetResult } from "@tauler/data";
import { type PageOptions, readPage } from "./page.js";

/** What to draw, with its data: whoever draws it needs no access to a source. */
export interface PictureRequest {
  document: DashboardDocument;
  /** Page to draw. Left out when the report has none. */
  page?: string;
  /** Only this widget of the page, at the size it has there. */
  widget?: string;
  /** Overrides the document's theme mode. */
  theme?: "light" | "dark";
  /** The value of every variable. */
  variables: VariableValues;
  /** The dataset runs the page needs (see `datasetRuns`), failed ones included. */
  results: {
    dataset: string;
    /** The values it ran with. */
    variables: VariableValues;
    result: DatasetResult;
  }[];
}

export interface Picture {
  /** The image, in base64. */
  data: string;
  mimeType: string;
  width: number;
  height: number;
  /** The page went on below the picture. */
  cut?: boolean;
}

/** Read the data a picture needs, as a viewer would, and have it drawn. */
export async function viewDashboard(
  provider: DatasetProvider,
  draw: (request: PictureRequest) => Promise<Picture>,
  document: DashboardDocument,
  options: PageOptions & { theme?: "light" | "dark" | undefined } = {},
): Promise<{ ok: true; picture: Picture } | { ok: false; errors: TaulerIssue[] }> {
  const read = await readPage(provider, document, options);
  if (!read.ok) return read;
  const { page, variables, results } = read.value;
  try {
    const picture = await draw({
      document,
      variables,
      results: [...results.values()],
      ...(page === undefined ? {} : { page }),
      ...(options.widget === undefined ? {} : { widget: options.widget }),
      ...(options.theme ? { theme: options.theme } : {}),
    });
    return { ok: true, picture };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: [issue("PICTURE_FAILED", message, "")] };
  }
}
