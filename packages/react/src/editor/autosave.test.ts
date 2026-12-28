import { createDashboard, type DashboardDocument } from "@tauler/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAutosave } from "./autosave.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
  const dashboard = createDashboard({ title: "One" });
  const saves: { title: string; version: number; done: (error?: unknown) => void }[] = [];
  const autosave = createAutosave(dashboard, {
    version: 1,
    delayMs: 500,
    save: (document: DashboardDocument, version: number) =>
      new Promise<number>((resolve, reject) => {
        saves.push({
          title: document.metadata.title,
          version,
          done: (error) => (error ? reject(error) : resolve(version + 1)),
        });
      }),
  });
  const states: string[] = [];
  autosave.subscribe(() => states.push(autosave.state.status));
  const rename = (title: string) =>
    dashboard.execute({ type: "dashboard.updateMetadata", payload: { title } });
  const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
  return { dashboard, autosave, saves, states, rename, wait };
}

describe("createAutosave", () => {
  it("saves once changes pause, on top of the version before", async () => {
    const { autosave, saves, states, rename, wait } = setup();
    rename("Two");
    await wait(400);
    rename("Three");
    await wait(400);
    expect(saves).toHaveLength(0);
    await wait(100);
    expect(saves).toMatchObject([{ title: "Three", version: 1 }]);
    saves[0]?.done();
    await wait();
    expect(autosave.state).toEqual({ status: "saved" });
    expect(autosave.version).toBe(2);
    expect(states).toEqual(["dirty", "dirty", "saving", "saved"]);
  });

  it("never runs two saves at once, and saves what changed during one", async () => {
    const { autosave, saves, rename, wait } = setup();
    rename("Two");
    await wait(500);
    rename("Three");
    await wait(5000);
    expect(saves).toHaveLength(1);
    saves[0]?.done();
    await wait();
    expect(autosave.state.status).toBe("dirty");
    await wait(500);
    expect(saves[1]).toMatchObject({ title: "Three", version: 2 });
  });

  it("reports a failed save and tries again on flush", async () => {
    const { autosave, saves, rename, wait } = setup();
    rename("Two");
    await wait(500);
    const error = new Error("conflict");
    saves[0]?.done(error);
    await wait();
    expect(autosave.state).toEqual({ status: "error", error });
    const flushed = autosave.flush();
    await wait();
    expect(saves[1]).toMatchObject({ title: "Two", version: 1 });
    saves[1]?.done();
    expect(await flushed).toEqual({ status: "saved" });
    await autosave.flush();
    expect(saves).toHaveLength(2);
  });

  it("loads another version without saving it, whatever was running", async () => {
    const { dashboard, autosave, saves, rename, wait } = setup();
    rename("Two");
    await wait(500);
    const restored = createDashboard({ title: "Restored" }).document;
    expect(autosave.load(restored, 7).ok).toBe(true);
    expect(autosave.state.status).toBe("saved");
    rename("Four");
    saves[0]?.done();
    await wait(500);
    // The save that was running stored something else: the version stays the loaded one.
    expect(saves[1]).toMatchObject({ title: "Four", version: 7 });
    expect(autosave.load({ nonsense: true }, 9).ok).toBe(false);
    expect(dashboard.document.metadata.title).toBe("Four");
  });

  it("stops", async () => {
    const { autosave, saves, rename, wait } = setup();
    rename("Two");
    autosave.stop();
    rename("Three");
    await wait(5000);
    expect(saves).toHaveLength(0);
  });
});
