import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { ERRORS, errorResponse, type McpHandler } from "./protocol.js";

/** A line longer than this is not a message: it is answered with an error and skipped. */
export const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;

/**
 * MCP over stdio: one JSON-RPC message per line. Messages are handled one at a time, in order;
 * the output carries protocol messages only. Resolves when the input ends.
 */
export async function serveLines(
  input: Readable,
  output: Writable,
  handle: McpHandler,
): Promise<void> {
  const lines = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY });
  const write = (message: unknown) =>
    new Promise<void>((resolve) => {
      if (!output.write(`${JSON.stringify(message)}\n`)) output.once("drain", resolve);
      else resolve();
    });
  for await (const line of lines) {
    if (line.trim() === "") continue;
    if (Buffer.byteLength(line) > MAX_MESSAGE_BYTES) {
      await write(errorResponse(ERRORS.invalidRequest, "Message too large."));
      continue;
    }
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      await write(errorResponse(ERRORS.parse, "Parse error: not JSON."));
      continue;
    }
    const response = await handle(message, { transport: "stdio" });
    if (response) await write(response);
  }
}
