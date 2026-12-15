import { describe, expect, it } from "vitest";
import { loadAdapters } from "./gateway.js";

const ids = (adapters: { id: string }[]) => adapters.map((a) => a.id).sort();

describe("loadAdapters", () => {
  it("adds only the database adapters the connections name", async () => {
    expect(ids(await loadAdapters({ api: { adapter: "rest", config: {} } }))).toEqual([
      "csv",
      "json",
      "rest",
    ]);
    expect(
      ids(
        await loadAdapters({
          a: { adapter: "postgres", config: {} },
          b: { adapter: "mongodb", config: {} },
        }),
      ),
    ).toEqual(["csv", "json", "mongodb", "postgres", "rest"]);
  });

  it("says which package to install when a database adapter is missing", async () => {
    const missing = async (pkg: string) => {
      throw Object.assign(new Error(`Cannot find package '${pkg}'`), {
        code: "ERR_MODULE_NOT_FOUND",
      });
    };
    await expect(loadAdapters({ db: { adapter: "mongodb", config: {} } }, missing)).rejects.toThrow(
      'A connection uses the "mongodb" adapter, but @tauler/mongodb is not installed: npm install @tauler/mongodb',
    );
  });
});
