import { builtinWidgets, createDashboard } from "@tauler/core";
import { describe, expect, it } from "vitest";
import { followAutoTitle, groupFields } from "./suggest.js";

function chart(title: string) {
  const dash = createDashboard();
  const res = dash.execute({
    type: "widget.add",
    payload: {
      id: "c",
      type: "bar-chart",
      title,
      encoding: { x: { field: "region" }, y: { field: "value" } },
    },
  });
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  return dash;
}

describe("followAutoTitle", () => {
  const setY = {
    type: "widget.setEncoding",
    payload: { id: "c", channel: "y", value: { field: "orders" } },
  };

  it("keeps an automatic title in step with the fields", () => {
    const dash = chart("Value by region");
    const commands = followAutoTitle(dash.document, setY, builtinWidgets);
    expect(dash.transaction(commands).ok).toBe(true);
    expect(dash.document.widgets.c?.title).toBe("Orders by region");
    const series = followAutoTitle(
      dash.document,
      {
        type: "widget.update",
        payload: { id: "c", changes: { encoding: { series: { field: "kind" } } } },
      },
      builtinWidgets,
    );
    expect(series[0]).toMatchObject({
      payload: { changes: { encoding: { series: { field: "kind" } } } },
    });
    expect(series[1]).toMatchObject({
      payload: { changes: { title: "Orders by region and kind" } },
    });
  });

  it("replaces the type's name but never a typed title", () => {
    expect(followAutoTitle(chart("Bar chart").document, setY, builtinWidgets)).toHaveLength(2);
    expect(followAutoTitle(chart("Pipeline").document, setY, builtinWidgets)).toEqual([setY]);
    const renamed = {
      type: "widget.update",
      payload: { id: "c", changes: { title: "Mine", encoding: { y: { field: "orders" } } } },
    };
    expect(followAutoTitle(chart("Value by region").document, renamed, builtinWidgets)).toEqual([
      renamed,
    ]);
  });
});

describe("groupFields", () => {
  it("lists groups in order of first appearance and loose fields last", () => {
    const fields = ["status", "id", "value", "clause", "renewal"].map((name) => ({ name }));
    const info = {
      status: { group: "Contract: Status" },
      value: { group: "Contract: Value" },
      renewal: { group: "Contract: Status", hint: "Next renewal date." },
    };
    expect(groupFields(fields, info).map(([g, list]) => [g, list.map((f) => f.name)])).toEqual([
      ["Contract: Status", ["status", "renewal"]],
      ["Contract: Value", ["value"]],
      [undefined, ["id", "clause"]],
    ]);
    expect(groupFields(fields, undefined)).toEqual([[undefined, fields]]);
  });
});
