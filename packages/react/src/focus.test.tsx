// @vitest-environment jsdom
import { builtinWidgets, type LayoutItem, type Widget } from "@tauler/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { resolveTheme } from "./format.js";
import type { WidgetRenderers } from "./renderers.js";
import { WidgetFrame } from "./widgetFrame.js";

afterEach(cleanup);

const item: LayoutItem = { widgetId: "sales", x: 0, y: 0, w: 6, h: 4 };
const renderers: WidgetRenderers = {
  "bar-chart": ({ id }) => <p>Chart {id}</p>,
  kpi: ({ id }) => <p>KPI {id}</p>,
};
const widgets = new Map(builtinWidgets);
const bar = widgets.get("bar-chart");
if (bar) widgets.set("bar-chart", { ...bar, requiresDataset: false, channels: {} });

function show(type = "bar-chart", enableFocus = true) {
  const widget = { type, title: "Monthly sales", description: "Revenue over time" } as Widget;
  return render(
    <WidgetFrame
      item={item}
      content={{
        id: "sales",
        widget,
        state: undefined,
        renderers,
        theme: resolveTheme(undefined, false),
        widgets,
      }}
      enableFocus={enableFocus}
    />,
  );
}

describe("widget focus mode", () => {
  it("opens an expanded dialog and restores focus when it closes", () => {
    show();
    const expand = screen.getByRole("button", { name: "Expand Monthly sales" });
    expect(document.activeElement).not.toBe(expand);
    fireEvent.click(expand);
    const dialog = screen.getByRole("dialog", { name: "Expanded Monthly sales" });
    expect(dialog).toBeTruthy();
    expect(within(dialog).getByText("Revenue over time")).toBeTruthy();
    expect(within(dialog).getByText("Chart sales")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(expand);
  });

  it("keeps focus unavailable for the editor and non-expandable widgets", () => {
    const editor = show("bar-chart", false);
    expect(screen.queryByRole("button", { name: /Expand/ })).toBeNull();
    editor.unmount();
    show("kpi");
    expect(screen.queryByRole("button", { name: /Expand/ })).toBeNull();
  });
});
