// @vitest-environment jsdom
import { createDashboard, type Transform } from "@tauler/core";
import { createDataEngine, memoryAdapter } from "@tauler/data";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FIELD_MIME } from "./drag.js";
import { DashboardEditor, parseValue, TransformBuilder } from "./index.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

function builder(transforms: Transform[], variables: string[] = []) {
  const onChange = vi.fn();
  render(
    <TransformBuilder
      transforms={transforms}
      fields={["region", "revenue"]}
      datasets={["targets"]}
      variables={variables}
      onChange={onChange}
    />,
  );
  return onChange;
}

describe("TransformBuilder", () => {
  it("adds a harmless filter step on the first field", () => {
    const onChange = builder([]);
    fireEvent.change(screen.getByLabelText("Add a step"), { target: { value: "filter" } });
    expect(onChange).toHaveBeenLastCalledWith([
      { type: "filter", field: "region", operator: "notEmpty" },
    ]);
  });

  it("edits a filter: operator, typed value on blur, or a variable", () => {
    const step: Transform = { type: "filter", field: "revenue", operator: "gt", value: 10 };
    const onChange = builder([step], ["minimum"]);
    const value = screen.getByLabelText("Value");
    fireEvent.change(value, { target: { value: "250" } });
    expect(onChange).not.toHaveBeenCalled(); // commits on blur, one undo step
    fireEvent.blur(value);
    expect(onChange).toHaveBeenLastCalledWith([{ ...step, value: 250 }]);

    fireEvent.change(screen.getByLabelText("Value from"), { target: { value: "minimum" } });
    expect(onChange).toHaveBeenLastCalledWith([{ ...step, value: { $var: "minimum" } }]);

    fireEvent.change(screen.getByLabelText("Operator"), { target: { value: "isNull" } });
    expect(onChange).toHaveBeenLastCalledWith([
      { type: "filter", field: "revenue", operator: "isNull" },
    ]);
  });

  it("edits both limits of a range; an empty one is no limit", () => {
    const step: Transform = { type: "filter", field: "revenue", operator: "gt", value: 10 };
    let onChange = builder([step]);
    fireEvent.change(screen.getByLabelText("Operator"), { target: { value: "between" } });
    const between = { ...step, operator: "between", value: [10, null] };
    expect(onChange).toHaveBeenLastCalledWith([between]);
    cleanup();

    onChange = builder([between as Transform], ["max"]);
    fireEvent.change(screen.getByLabelText("To from"), { target: { value: "max" } });
    expect(onChange).toHaveBeenLastCalledWith([{ ...between, value: [10, { $var: "max" }] }]);
    const from = screen.getByLabelText("From");
    fireEvent.change(from, { target: { value: "0" } });
    fireEvent.blur(from);
    expect(onChange).toHaveBeenLastCalledWith([{ ...between, value: [0, null] }]);
    fireEvent.change(from, { target: { value: "" } });
    fireEvent.blur(from);
    expect(onChange).toHaveBeenLastCalledWith([{ ...between, value: [null, null] }]);
    fireEvent.change(screen.getByLabelText("Operator"), { target: { value: "lt" } });
    expect(onChange).toHaveBeenLastCalledWith([{ ...step, operator: "lt", value: 10 }]);
  });

  it("takes the report's words for empty, true and false", () => {
    const labels = { empty: "(empty)", true: "Yes", false: "No" };
    expect(parseValue("Yes", "eq", labels)).toBe(true);
    expect(parseValue("No, (empty), x", "in", labels)).toEqual([false, null, "x"]);
    expect(parseValue("Yes", "eq")).toBe("Yes");
  });

  it("moves and removes steps", () => {
    const a: Transform = { type: "limit", count: 5 };
    const b: Transform = { type: "sort", by: [{ field: "revenue", order: "desc" }] };
    const onChange = builder([a, b]);
    fireEvent.click(screen.getByLabelText("Move step 2 up"));
    expect(onChange).toHaveBeenLastCalledWith([b, a]);
    fireEvent.click(screen.getByLabelText("Remove step 1"));
    expect(onChange).toHaveBeenLastCalledWith([b]);
  });

  it("edits aggregates and joins", () => {
    const onChange = builder([
      { type: "aggregate", groupBy: ["region"], measures: [{ operation: "count", as: "n" }] },
      { type: "join", dataset: "", on: [{ left: "region", right: "region" }] },
    ]);
    const group = screen.getByLabelText("Group by (comma-separated)");
    fireEvent.change(group, { target: { value: "region, month" } });
    fireEvent.blur(group);
    expect(onChange.mock.lastCall?.[0][0]).toMatchObject({ groupBy: ["region", "month"] });

    fireEvent.change(screen.getByLabelText("Dataset to join"), { target: { value: "targets" } });
    expect(onChange.mock.lastCall?.[0][1]).toMatchObject({ dataset: "targets" });
    const keys = screen.getByLabelText("Keys: this = other, comma-separated");
    fireEvent.change(keys, { target: { value: "region = area" } });
    fireEvent.blur(keys);
    expect(onChange.mock.lastCall?.[0][1]).toMatchObject({
      on: [{ left: "region", right: "area" }],
    });
  });

  it("keeps the text of an edit the editor refuses, to correct it", () => {
    const onChange = builder([{ type: "calculate", as: "m", expression: "1" }]);
    onChange.mockReturnValue(false);
    const input = screen.getByLabelText(/^Expression/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "round(revenue / 3" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledOnce();
    expect(input.value).toBe("round(revenue / 3");
  });

  it("edits ranges: how many, how wide and what to measure", () => {
    const onChange = builder([{ type: "bin", field: "revenue", bins: 10 }]);
    const type = (label: string, value: string) => {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
      fireEvent.blur(screen.getByLabelText(label));
      return onChange.mock.lastCall?.[0][0];
    };
    expect(type("Most ranges", "20")).toEqual({ type: "bin", field: "revenue", bins: 20 });
    expect(type("Most ranges", "99999")).toMatchObject({ bins: 1000 });
    expect(type("Most ranges", "1")).toMatchObject({ bins: 2 });
    expect(type("As 1", "orders")).toMatchObject({
      measures: [{ operation: "count", as: "orders" }],
    });
    fireEvent.change(screen.getByLabelText("Ranges by"), { target: { value: "width" } });
    expect(onChange.mock.lastCall?.[0][0]).toEqual({ type: "bin", field: "revenue", width: 10 });
    cleanup();

    const onWidth = builder([{ type: "bin", field: "revenue", width: 10 }]);
    const width = screen.getByLabelText("Range width");
    fireEvent.change(width, { target: { value: "0.5" } });
    fireEvent.blur(width);
    expect(onWidth.mock.lastCall?.[0][0]).toEqual({ type: "bin", field: "revenue", width: 0.5 });
    cleanup();

    // What cannot be used is not left in the box as if it were in force.
    const rejected = (step: Transform, label: string, text: string) => {
      const onReject = builder([step]);
      const input = screen.getByLabelText(label) as HTMLInputElement;
      fireEvent.change(input, { target: { value: text } });
      fireEvent.blur(input);
      expect(onReject).not.toHaveBeenCalled();
      const shown = input.value;
      cleanup();
      return shown;
    };
    for (const text of ["0,5", "0", "-1", "abc", "1e999"])
      expect(rejected({ type: "bin", field: "revenue", width: 10 }, "Range width", text)).toBe(
        "10",
      );
    expect(rejected({ type: "bin", field: "revenue", bins: 1000 }, "Most ranges", "99999")).toBe(
      "1000",
    );

    const onAdd = builder([]);
    fireEvent.change(screen.getByLabelText("Add a step"), { target: { value: "bin" } });
    expect(onAdd).toHaveBeenLastCalledWith([{ type: "bin", field: "region", bins: 10 }]);
  });

  it("parses typed values as JSON where they parse", () => {
    expect(parseValue("12", "eq")).toBe(12);
    expect(parseValue("north", "eq")).toBe("north");
    expect(parseValue("true", "eq")).toBe(true);
    expect(parseValue("north, 2, south", "in")).toEqual(["north", 2, "south"]);
  });
});

describe("editor data drawer and field drag", () => {
  function setup() {
    const dash = createDashboard({ title: "Edit me" });
    const res = dash.transaction([
      { type: "source.add", payload: { id: "mem", adapter: "memory", connectionRef: "main" } },
      { type: "dataset.add", payload: { id: "sales", source: "mem", query: { table: "sales" } } },
      { type: "widget.add", payload: { id: "chart", type: "bar-chart", title: "Chart" } },
    ]);
    if (!res.ok) throw new Error(JSON.stringify(res.errors));
    const provider = createDataEngine({
      adapters: [memoryAdapter],
      connections: () => ({
        tables: {
          sales: [
            { region: "north", revenue: 100 },
            { region: "south", revenue: 50 },
          ],
        },
      }),
    });
    render(<DashboardEditor dashboard={dash} provider={provider} panels />);
    return dash;
  }

  it("builds transforms in the data drawer as undoable commands", async () => {
    const dash = setup();
    fireEvent.click(screen.getByRole("button", { name: /^sales/ }));
    const drawer = await screen.findByRole("region", { name: "Dataset sales" });
    await within(drawer).findAllByText("region");
    fireEvent.change(within(drawer).getByLabelText("Add a step"), { target: { value: "limit" } });
    expect(dash.document.datasets.sales?.transforms).toEqual([{ type: "limit", count: 100 }]);
    fireEvent.click(within(drawer).getByLabelText("Remove step 1"));
    expect(dash.document.datasets.sales?.transforms).toBeUndefined();
  });

  it("drops a field from the field list onto a well, bringing its dataset", async () => {
    const dash = setup();
    fireEvent.click(screen.getByRole("button", { name: /^sales/ }));
    const list = await screen.findByRole("list", { name: "Fields of sales" });
    const item = within(list).getByText("revenue");
    const store = new Map<string, string>();
    const dataTransfer = {
      setData: (k: string, v: string) => store.set(k, v),
      getData: (k: string) => store.get(k) ?? "",
      get types() {
        return [...store.keys()];
      },
    };
    fireEvent.dragStart(item, { dataTransfer });
    expect(store.has(FIELD_MIME)).toBe(true);

    const frame = screen.getByText("Chart").closest("[aria-selected]");
    if (!frame) throw new Error("no canvas item");
    fireEvent.focus(frame); // selects the visual, as a click or Tab does
    const well = (await screen.findByLabelText("Y-axis")).closest(".tauler-well");
    if (!well) throw new Error("no well");
    fireEvent.dragOver(well, { dataTransfer });
    fireEvent.drop(well, { dataTransfer });
    await waitFor(() =>
      expect(dash.document.widgets.chart).toMatchObject({
        dataset: "sales",
        encoding: { y: { field: "revenue" } },
      }),
    );
    dash.undo();
    expect(dash.document.widgets.chart?.dataset).toBeUndefined();
  });
});
