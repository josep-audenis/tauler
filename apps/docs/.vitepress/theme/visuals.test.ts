import { builtinWidgets, validateWidgetConfig } from "@tauler/core";
import { describe, expect, it } from "vitest";
import { visuals, widgetJson } from "./visuals.js";

const widgets = visuals.map((visual) => JSON.parse(widgetJson(visual, true)));

describe("the gallery on the landing page", () => {
  it("shows every visual there is", () => {
    const types = [...builtinWidgets.keys()];
    expect(widgets.map((w) => w.type).sort()).toEqual(
      // A text box and a filter are no views of data.
      types.filter((type) => type !== "text" && type !== "slicer").sort(),
    );
  });

  it("shows JSON that is valid", () => {
    expect(widgets.flatMap((w) => validateWidgetConfig(w.type, w, builtinWidgets))).toEqual([]);
  });
});
