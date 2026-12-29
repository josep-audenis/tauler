import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";

/** Sends a DevTools command to the tab and resolves to its result. */
export type Send = <T = unknown>(method: string, params?: object) => Promise<T>;

const FLAGS = [
  "--headless=new",
  // Commands go through two pipes of the process: no port that others could connect to.
  "--remote-debugging-pipe",
  "--hide-scrollbars",
  "--no-first-run",
  "--no-default-browser-check",
  // The browser itself reaches nothing either: no updates, sync or reports.
  "--host-resolver-rules=MAP * ~NOTFOUND",
  "--disable-background-networking",
  "--disable-breakpad",
  "--disable-component-update",
  "--disable-crash-reporter",
  "--disable-extensions",
  "--disable-sync",
];

/** What a browser needs of the environment. The rest may hold tokens and passwords. */
const ENVIRONMENT =
  /^(path|home|userprofile|systemroot|systemdrive|windir|temp|tmp|tmpdir|(local)?appdata|programdata|programfiles.*|lang|lc_.*|tz|fontconfig_.*|xdg_.*)$/i;

export const withoutSecrets = (env: NodeJS.ProcessEnv) =>
  Object.fromEntries(Object.entries(env).filter(([name]) => ENVIRONMENT.test(name)));

/** Runs `work` on a blank tab of a browser of its own, which is gone when this settles. */
export async function withBrowser<T>(
  path: string,
  timeoutMs: number,
  work: (send: Send) => Promise<T>,
): Promise<T> {
  const profile = await mkdtemp(join(tmpdir(), "tauler-picture-"));
  try {
    return await run(path, [...FLAGS, `--user-data-dir=${profile}`], timeoutMs, work);
  } finally {
    // Its helper processes can hold on to files for a moment after it is stopped.
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

async function run<T>(
  path: string,
  args: string[],
  timeoutMs: number,
  work: (send: Send) => Promise<T>,
): Promise<T> {
  const child = spawn(path, args, {
    env: withoutSecrets(process.env),
    stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"],
    windowsHide: true,
    // A process group of its own, to stop it together with its helpers.
    detached: process.platform !== "win32",
  });
  const [, , log, input, output] = child.stdio as [null, null, Readable, Writable, Readable];
  const pipes = [log, input, output];
  // A pipe breaks when the browser stops, and that it stopped is what gets reported.
  for (const pipe of pipes) pipe.on("error", () => {});
  let said = "";
  log.setEncoding("utf8").on("data", (text: string) => {
    said = (said + text).slice(-2000);
  });

  let timer: NodeJS.Timeout | undefined;
  const stopped = new Promise<Error>((resolve) => {
    child.once("error", (error) => resolve(new Error(`Cannot start ${path}: ${error.message}`)));
    child.once("close", (code) =>
      resolve(new Error(`The browser stopped (code ${code}). ${said.trim()}`.trim())),
    );
  });
  const late = new Promise<Error>((resolve) => {
    timer = setTimeout(resolve, timeoutMs, new Error(`No picture after ${timeoutMs / 1000} s.`));
  });
  try {
    return await Promise.race([
      connect(input, output).then(work),
      Promise.race([stopped, late]).then((error) => Promise.reject(error)),
    ]);
  } finally {
    clearTimeout(timer);
    kill(child);
    // Its pipes close with the last of its processes. Not waited for without end: calls queue up.
    await Promise.race([stopped, sleep(2000, undefined, { ref: false })]);
    for (const pipe of pipes) pipe.destroy();
  }
}

/** Stops the browser and its helpers: one left behind could write to the profile once it is gone. */
function kill(child: ChildProcess) {
  if (process.platform === "win32" || child.pid === undefined) child.kill("SIGKILL");
  else
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {} // none of them is left
}

/** The DevTools protocol, as much as is needed: JSON messages, each ended by a zero byte. */
async function connect(input: Writable, output: Readable): Promise<Send> {
  interface Answer {
    id?: number;
    result?: unknown;
    error?: { message: string };
  }
  const waiting = new Map<number, (answer: Answer) => void>();
  let buffer = "";
  output.setEncoding("utf8").on("data", (text: string) => {
    const messages = (buffer + text).split("\0");
    buffer = messages.pop() ?? "";
    for (const message of messages) {
      const answer = JSON.parse(message) as Answer;
      if (answer.id === undefined) continue; // an event
      waiting.get(answer.id)?.(answer);
      waiting.delete(answer.id);
    }
  });

  let last = 0;
  const command = <T>(method: string, params: object, sessionId?: string) =>
    new Promise<T>((resolve, reject) => {
      const id = ++last;
      waiting.set(id, ({ result, error }) =>
        error ? reject(new Error(`${method}: ${error.message}`)) : resolve(result as T),
      );
      input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  const { targetId } = await command<{ targetId: string }>("Target.createTarget", {
    url: "about:blank",
  });
  const { sessionId } = await command<{ sessionId: string }>("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  return (method, params = {}) => command(method, params, sessionId);
}
