import { createDashboard } from "@tauler/core";
import { describe, expect, it } from "vitest";
import {
  createDataEngine,
  csvAdapter,
  csvToFrame,
  detectDelimiter,
  parseCsv,
  toRows,
} from "./index.js";

describe("CSV", () => {
  it("parses RFC 4180 quoting, escapes, CRLF and a BOM", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n"multi\nline",2\n', ",")).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["multi\nline", "2"],
    ]);
  });

  it("detects delimiters", () => {
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(detectDelimiter("a\tb\n1\t2")).toBe("\t");
    expect(detectDelimiter("a,b\n1,2")).toBe(",");
  });

  it("types columns: numbers, comma decimals in ;-files, booleans, nulls, dates", () => {
    const frame = csvToFrame(
      "mes;import;actiu;nota\n2026-01-01;1,5;true;\n2026-02-01;20;false;hola\n",
    );
    expect(frame.fields.map((f) => [f.name, f.type])).toEqual([
      ["mes", "date"],
      ["import", "number"],
      ["actiu", "boolean"],
      ["nota", "string"],
    ]);
    expect(toRows(frame)[0]).toEqual({ mes: "2026-01-01", import: 1.5, actiu: true, nota: null });
  });

  it("keeps mixed columns as text and names blank headers", () => {
    const frame = csvToFrame("id,\n1,a\nx,b\n");
    expect(frame.fields.map((f) => [f.name, f.type])).toEqual([
      ["id", "string"],
      ["column2", "string"],
    ]);
  });

  it("runs through the engine with discovery", async () => {
    const dash = createDashboard();
    const res = dash.transaction([
      { type: "source.add", payload: { id: "f", adapter: "csv", connectionRef: "file" } },
      { type: "dataset.add", payload: { id: "d", source: "f" } },
    ]);
    if (!res.ok) throw new Error("setup");
    const engine = createDataEngine({
      adapters: [csvAdapter],
      connections: () => ({ text: "a,b\n1,2\n3,4\n" }),
    });
    const data = await engine.runDataset(res.document, "d");
    expect(data.ok && data.frame.columns.b).toEqual([2, 4]);
    const described = await engine.describeSource(res.document, "f");
    expect(described.ok && described.description.collections[0]?.rowCount).toBe(2);
  });
});
