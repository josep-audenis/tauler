/** Drag payload for a visual type, from the palette to the canvas. */
export const VISUAL_MIME = "application/x-tauler-visual";

/** Drag payload for a dataset field, from the data panel's field list to a visual's wells. */
export const FIELD_MIME = "application/x-tauler-field";

export interface DraggedField {
  dataset: string;
  field: string;
}

/** The field being dropped, or undefined when the drag carries something else. */
export function droppedField(data: DataTransfer): DraggedField | undefined {
  try {
    const value = JSON.parse(data.getData(FIELD_MIME)) as Partial<DraggedField>;
    return typeof value.dataset === "string" && typeof value.field === "string"
      ? { dataset: value.dataset, field: value.field }
      : undefined;
  } catch {
    return undefined;
  }
}
