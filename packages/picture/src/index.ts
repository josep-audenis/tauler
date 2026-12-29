import { readFile, stat } from "node:fs/promises";
import type { Picture, PictureRequest } from "@tauler/agent";
import { type Send, withBrowser } from "./browser.js";

export interface PictureOptions {
  /** The Chrome, Edge or Chromium to start. Nothing is searched for or downloaded. */
  browser: string;
  /** Default 30 seconds, for each picture. */
  timeoutMs?: number;
}

/** Pixels. Reports are drawn this wide; models do not take images over the height. */
const WIDTH = 1200;
const MAX_HEIGHT = 8000;

/**
 * Draws dashboards as PNG: the `picture` of an agent session. Each one starts the browser on a
 * profile of its own and stops it after. The page has no network and gets the data it shows,
 * never the means to read more.
 */
export async function createPictures(
  options: PictureOptions,
): Promise<(request: PictureRequest) => Promise<Picture>> {
  const program = await stat(options.browser).catch(() => undefined);
  if (!program?.isFile()) throw new Error(`There is no browser at ${options.browser}.`);
  const page = await readFile(new URL("../dist/page.html", import.meta.url), "utf8");
  return (request) =>
    withBrowser(options.browser, options.timeoutMs ?? 30_000, (send) => take(send, page, request));
}

async function take(send: Send, page: string, request: PictureRequest): Promise<Picture> {
  await send("Emulation.setDeviceMetricsOverride", {
    width: WIDTH,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  // Drawn at once, without entrance animations.
  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  // Numbers and dates as people on this machine see them.
  await send("Emulation.setLocaleOverride", {
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
  });
  const { frameTree } = await send<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree");
  await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: page });

  // The document is untrusted: it goes in as a string that the page parses, not as code.
  const { result, exceptionDetails } = await send<{
    result: { value: { x: number; y: number; width: number; height: number } };
    exceptionDetails?: { text: string; exception?: { description?: string } };
  }>("Runtime.evaluate", {
    expression: `tauler.draw(${JSON.stringify(JSON.stringify(request))})`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (exceptionDetails)
    throw new Error(
      (exceptionDetails.exception?.description ?? exceptionDetails.text).split("\n")[0],
    );
  const { x, y } = result.value;
  const width = Math.ceil(result.value.width);
  const full = Math.ceil(result.value.height);
  const height = Math.min(full, MAX_HEIGHT);
  const { data } = await send<{ data: string }>("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x, y, width, height, scale: 1 },
  });
  return { data, mimeType: "image/png", width, height, ...(full > height ? { cut: true } : {}) };
}
