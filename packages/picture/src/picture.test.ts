import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Picture, viewDashboard } from "@tauler/agent";
import { createDashboard } from "@tauler/core";
import { createDataEngine, memoryAdapter } from "@tauler/data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withBrowser, withoutSecrets } from "./browser.js";
import { createPictures } from "./index.js";

/** Path of a Chrome, Edge or Chromium. Without it only the tests that start none run. */
const browser = process.env.TAULER_BROWSER ?? "";
const page = new URL("../dist/page.html", import.meta.url);
const left = () => readdirSync(tmpdir()).filter((name) => name.startsWith("tauler-picture-"));
const slow = { timeout: 60_000 };

beforeAll(() => {
  execFileSync(process.execPath, [
    fileURLToPath(new URL("../scripts/build-page.mjs", import.meta.url)),
  ]);
}, 60_000);

function report() {
  const dash = createDashboard({ id: "r", title: "</script><b id=x>" });
  const kpi = (id: string, title: string, x: number) => ({
    type: "widget.add" as const,
    payload: {
      id,
      type: "kpi",
      title,
      dataset: "rows",
      encoding: { value: { field: "n" } },
      position: { x, y: 0, w: 6, h: 2 },
    },
  });
  const done = dash.transaction([
    { type: "source.add", payload: { id: "mem", adapter: "memory" } },
    { type: "dataset.add", payload: { id: "rows", source: "mem", query: { table: "rows" } } },
    { type: "dataset.add", payload: { id: "gone", source: "mem", query: { table: "gone" } } },
    kpi("first", "</script><script>document.body.remove()</script>\u2028", 0),
    kpi("second", "Second", 6),
    {
      type: "widget.add",
      payload: {
        id: "bars",
        type: "bar-chart",
        dataset: "rows",
        encoding: { x: { field: "name" }, y: { field: "n" } },
        position: { x: 0, y: 2, w: 12, h: 4 },
      },
    },
    { type: "widget.add", payload: { id: "broken", type: "table", dataset: "gone" } },
  ]);
  if (!done.ok) throw new Error(JSON.stringify(done.errors));
  return dash.document;
}
const provider = createDataEngine({
  adapters: [memoryAdapter],
  connections: () => ({
    tables: {
      rows: [
        { name: "a", n: 1 },
        { name: "b", n: 2 },
      ],
    },
  }),
});

it("refuses to start without a browser, and says so when it is not one", async () => {
  await expect(createPictures({ browser: join(tmpdir(), "no-such-browser") })).rejects.toThrow(
    "There is no browser at",
  );
  const folder = await mkdtemp(join(tmpdir(), "tauler-test-"));
  const file = join(folder, "browser.txt");
  await writeFile(file, "not a program");
  const picture = await createPictures({ browser: file });
  const result = await viewDashboard(provider, picture, report());
  expect(result).toMatchObject({ ok: false, errors: [{ code: "PICTURE_FAILED" }] });
  await rm(folder, { recursive: true });
  // A program that stops at once: what it said is passed on.
  const node = await viewDashboard(
    provider,
    await createPictures({ browser: process.execPath }),
    report(),
  );
  expect(node).toMatchObject({ ok: false, errors: [{ code: "PICTURE_FAILED" }] });
  expect(JSON.stringify(node)).toMatch(/The browser stopped \(code \d+\)\..*bad option/);
  expect(left()).toEqual([]);
});

it.skipIf(process.platform === "win32")("stops the browser's helpers with it", async () => {
  const folder = await mkdtemp(join(tmpdir(), "tauler-test-"));
  const file = join(folder, "browser.sh");
  // A helper that writes to the profile a little after the browser was told to stop.
  await writeFile(
    file,
    '#!/bin/sh\nfor a; do dir=$(echo "$a" | cut -d= -f2); done\n(sleep 1; mkdir -p "$dir/late") &\nsleep 20\n',
    { mode: 0o755 },
  );
  await expect(withBrowser(file, 200, () => new Promise(() => {}))).rejects.toThrow("No picture");
  await new Promise((done) => setTimeout(done, 1500));
  expect(left()).toEqual([]);
  await rm(folder, { recursive: true });
});

it("starts the browser without the server's tokens and connection strings", () => {
  const { PATH, SystemRoot, LC_ALL } = { PATH: "/bin", SystemRoot: "C:", LC_ALL: "ca" };
  const secrets = { TAULER_GATEWAY_TOKEN: "x", PG_URL: "x", AWS_SECRET_ACCESS_KEY: "x" };
  expect(withoutSecrets({ PATH, SystemRoot, LC_ALL, ...secrets })).toEqual({
    PATH,
    SystemRoot,
    LC_ALL,
  });
});

describe.skipIf(!browser)("pictures", () => {
  let draw: Awaited<ReturnType<typeof createPictures>>;
  beforeAll(async () => {
    draw = await createPictures({ browser });
  });
  afterAll(() => expect(left()).toEqual([]));

  /** Size as the PNG itself says. */
  const size = ({ data }: Picture) => {
    const bytes = Buffer.from(data, "base64");
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  };

  it("draws a page, a widget of it and another theme", slow, async () => {
    const view = async (options = {}) => {
      const result = await viewDashboard(provider, draw, report(), options);
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      expect(size(result.picture)).toEqual([result.picture.width, result.picture.height]);
      return result.picture;
    };
    const [whole, dark, first, second] = await Promise.all([
      view(),
      view({ theme: "dark" }),
      view({ widget: "first" }),
      view({ widget: "second" }),
    ]);
    expect(whole.width).toBe(1200);
    expect(whole.height).toBeGreaterThan(600);
    expect([dark.width, dark.height]).toEqual([whole.width, whole.height]);
    expect(dark.data).not.toBe(whole.data);
    expect(first.width).toBeGreaterThan(500);
    expect(first.width).toBeLessThan(600);
    expect(second.data).not.toBe(first.data);
  });

  it("cuts a page that is too tall for a model, and says so", slow, async () => {
    const doc = report();
    const items = doc.layout.items.map((item) =>
      item.widgetId === "broken" ? { ...item, y: 400 } : item,
    );
    const tall = { ...doc, layout: { ...doc.layout, items } };
    const result = await viewDashboard(provider, draw, tall);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.picture).toMatchObject({ width: 1200, height: 8000, cut: true });
    expect(size(result.picture)).toEqual([1200, 8000]);
  });

  it("stops a browser that takes too long", slow, async () => {
    const hurried = await createPictures({ browser, timeoutMs: 50 });
    expect(await viewDashboard(provider, hurried, report())).toMatchObject({
      ok: false,
      errors: [{ code: "PICTURE_FAILED", message: "No picture after 0.05 s." }],
    });
    expect(left()).toEqual([]);
  });

  it("gives the page no network, twice over", slow, async () => {
    let requests = 0;
    const server = createServer((_request, response) => {
      requests++;
      response.setHeader("access-control-allow-origin", "*").end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    /** What the page's policy refused while it tried to reach the server and to run a script. */
    const refused = (html: string) =>
      withBrowser(browser, 30_000, async (send) => {
        const { frameTree } = await send<{ frameTree: { frame: { id: string } } }>(
          "Page.getFrameTree",
        );
        await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
        const { result } = await send<{ result: { value: string[] } }>("Runtime.evaluate", {
          expression: `(async () => {
            const refused = [];
            document.addEventListener("securitypolicyviolation", (e) =>
              refused.push(e.effectiveDirective));
            const image = new Image();
            image.src = ${JSON.stringify(url)};
            await image.decode().catch(() => {});
            await fetch(${JSON.stringify(url)}).catch(() => {});
            const script = document.createElement("script");
            script.textContent = "document.title = 'ran'";
            document.body.append(script);
            await new Promise((done) => setTimeout(done, 100));
            return [...refused, document.title];
          })()`,
          awaitPromise: true,
          returnByValue: true,
        });
        return result.value;
      });
    expect(await refused(await readFile(page, "utf8"))).toEqual([
      "img-src",
      "connect-src",
      "script-src-elem",
      "Tauler",
    ]);
    // Without the policy, the browser still reaches nothing.
    expect(await refused("<!doctype html><body>")).toEqual(["ran"]);
    expect(requests).toBe(0);
    server.close();
  });
});
