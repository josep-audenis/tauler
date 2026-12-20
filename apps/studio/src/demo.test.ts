import { builtinWidgets } from "@tauler/core";
import { createDataEngine, csvAdapter, jsonAdapter } from "@tauler/data";
import { suggestEncoding } from "@tauler/react/editor";
import { describe, expect, it } from "vitest";
import { createDemoDashboard, demoConnection } from "./demo.js";

const { document } = createDemoDashboard();
const engine = createDataEngine({
  adapters: [csvAdapter, jsonAdapter],
  connections: (ref) => demoConnection(ref) ?? {},
});
const frames = Object.fromEntries(
  await Promise.all(
    Object.keys(document.datasets).map(async (id) => {
      const result = await engine.runDataset(document, id);
      if (!result.ok) throw new Error(`${id}: ${result.errors[0]?.message}`);
      return [id, result.frame] as const;
    }),
  ),
);

describe("the demo", () => {
  it("shows every built-in visual", () => {
    const used = new Set(Object.values(document.widgets).map((w) => w.type));
    expect([...builtinWidgets.keys()].filter((type) => !used.has(type))).toEqual([]);
  });

  it("uses fields that its data has", () => {
    for (const [id, widget] of Object.entries(document.widgets)) {
      const fields = widget.dataset ? frames[widget.dataset]?.fields.map((f) => f.name) : [];
      const bound = Object.values(widget.encoding ?? {}).map((channel) => channel.field);
      expect(fields, id).toEqual(expect.arrayContaining(bound));
    }
  });

  it("has a table whose suggested fields complete every visual", () => {
    const incomplete = [...builtinWidgets.values()].filter(
      (def) =>
        !Object.values(frames).some((frame) => {
          const encoding = suggestEncoding(def, frame);
          return Object.entries(def.channels).every(([c, spec]) => !spec.required || encoding[c]);
        }),
    );
    expect(incomplete.map((def) => def.type)).toEqual([]);
  });
});
