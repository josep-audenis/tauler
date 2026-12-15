import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { type Command, issue, type TaulerIssue } from "@tauler/core";
import { connectData, previewDataset } from "./data.js";
import { loadDocument, saveDocument } from "./document.js";
import { serveHttp } from "./http.js";
import { inspectDashboard } from "./inspect.js";
import { auditToFile, serveStdio } from "./mcp.js";
import { loadPolicy } from "./policy.js";
import { SCHEMAS } from "./schemas.js";

/** Exit codes, stable for scripts and agents. */
export const EXIT = {
  ok: 0,
  /** The document or the requested change is invalid; nothing was written. */
  invalid: 1,
  /** Bad usage, unreadable files, unreachable gateway. */
  usage: 2,
  /** The dataset query failed. */
  data: 3,
} as const;

export interface Io {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Reads all of stdin (for `apply <file> -`). */
  stdin: () => Promise<string>;
  env: Record<string, string | undefined>;
}

const defaultIo: Io = {
  stdout: (t) => process.stdout.write(t),
  stderr: (t) => process.stderr.write(t),
  stdin: async () => {
    let text = "";
    for await (const chunk of process.stdin) text += chunk;
    return text;
  },
  env: process.env,
};

export const USAGE = `Usage: tauler <command> [options]

Commands:
  validate <file>                    Check a dashboard document (schema, references, layout).
  inspect <file>                     Summarize pages, variables, sources, datasets and widgets.
  apply <file> <commands.json|->     Apply commands atomically and save the file.
      --dry-run                      Validate and show the result without saving.
      --expected-hash <sha256>       Refuse if the file changed since \`inspect\` reported this hash.
      --out <file>                   Write the result elsewhere instead of in place.
  schema [document|commands|widgets|theme]   Print JSON Schema for agents and editors.
  query <file> <datasetId>           Preview a dataset through a gateway.
      --var name=value               Set a report variable (value parsed as JSON, else text). Repeatable.
      --limit <rows>                 Rows to show (default 20, max 1000).
      --timeout <ms>                 Query timeout (default 30000).
  mcp <file>                         Serve the document to an AI agent over MCP (stdio).
      --read-only                    Refuse changes (dry runs only).
      --policy <policy.json>         Limit the tools offered and the command types accepted.
      --audit-log <file.jsonl>       Append one JSON line per change attempt (default: stderr).
      --http                         Serve MCP over Streamable HTTP at /mcp instead of stdio.
      --host <address>               HTTP interface (default 127.0.0.1; others need a token).
      --port <port>                  HTTP port (default 4290).
                                     Clients send TAULER_MCP_TOKEN as a bearer token.

Data access (query, mcp):
  --gateway <url>                    A running Tauler gateway (token from TAULER_GATEWAY_TOKEN).
  --config <gateway.json>            Run a gateway in-process from its config file.

Global: --json for machine-readable output, -h/--help.
Exit codes: 0 ok, 1 invalid document or change, 2 usage or I/O error, 3 query failed.`;

function printIssues(io: Io, issues: TaulerIssue[]) {
  for (const i of issues)
    io.stderr(
      `${i.severity === "warning" ? "warning" : "error"} ${i.code}${i.path ? ` ${i.path}` : ""}: ${i.message}\n`,
    );
}

/** Variable values from `--var name=value`: JSON when it parses (numbers, lists), else text. */
export function parseVars(pairs: readonly string[]): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const pair of pairs) {
    const at = pair.indexOf("=");
    if (at <= 0) throw new Error(`--var expects name=value, got "${pair}".`);
    const raw = pair.slice(at + 1);
    try {
      values[pair.slice(0, at)] = JSON.parse(raw);
    } catch {
      values[pair.slice(0, at)] = raw;
    }
  }
  return values;
}

/** Run one CLI invocation; resolves to the exit code. */
export async function run(argv: readonly string[], io: Io = defaultIo): Promise<number> {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (error) {
    io.stderr(`${(error as Error).message}\n\n${USAGE}\n`);
    return EXIT.usage;
  }
  const { values: o, positionals } = parsed;
  const [command, file, extra] = positionals;
  const json = o.json === true;
  const out = (value: unknown, human: string) =>
    io.stdout(json ? `${JSON.stringify(value, null, 2)}\n` : human);
  const usage = (message: string) => {
    io.stderr(`${message}\n\n${USAGE}\n`);
    return EXIT.usage;
  };
  /** Environment problems (files, config, network): the message is enough. */
  const failed = (message: string) => {
    io.stderr(`${message}\n`);
    return EXIT.usage;
  };

  if (o.help || !command) {
    io.stdout(`${USAGE}\n`);
    return command || o.help ? EXIT.ok : EXIT.usage;
  }

  if (command === "schema") {
    const what = file ?? "document";
    const schema = SCHEMAS[what];
    if (!schema) return usage(`Unknown schema "${what}".`);
    io.stdout(`${JSON.stringify(schema(), null, 2)}\n`);
    return EXIT.ok;
  }

  if (!["validate", "inspect", "apply", "query", "mcp"].includes(command))
    return usage(`Unknown command "${command}".`);
  if (!file) return usage(`${command} needs a document file.`);

  if (command === "mcp") {
    const port = o.port === undefined ? undefined : Number(o.port);
    if (port !== undefined && !(Number.isInteger(port) && port >= 0 && port < 65536))
      return usage(`--port must be a port number, not "${o.port}".`);
    let options: Parameters<typeof serveStdio>[0];
    try {
      const policy = o.policy ? await loadPolicy(o.policy) : undefined;
      const audit = o["audit-log"] ? auditToFile(o["audit-log"]) : undefined;
      // Fails early if the log cannot be written, and records how the server was started.
      audit?.({
        time: new Date().toISOString(),
        event: "start",
        file,
        transport: o.http ? "http" : "stdio",
        readOnly: o["read-only"] === true || policy?.readOnly === true,
        ...(o.policy ? { policy: o.policy } : {}),
      });
      const data = await connectData({
        gateway: o.gateway,
        token: io.env.TAULER_GATEWAY_TOKEN,
        config: o.config,
      });
      options = {
        path: file,
        readOnly: o["read-only"] === true,
        policy,
        data,
        ...(audit ? { audit } : {}),
      };
    } catch (error) {
      return failed((error as Error).message);
    }
    if (!o.http) {
      await serveStdio(options);
      return EXIT.ok;
    }
    try {
      const http = await serveHttp({
        ...options,
        ...(o.host ? { host: o.host } : {}),
        ...(port !== undefined ? { port } : {}),
        token: io.env.TAULER_MCP_TOKEN,
      });
      io.stderr(`Tauler MCP server listening on ${http.url}\n`);
    } catch (error) {
      return failed((error as Error).message);
    }
    return EXIT.ok;
  }

  const loaded = await loadDocument(file);
  if (!loaded.ok) {
    const io_error = loaded.errors.some(
      (e) => e.code === "FILE_NOT_FOUND" || e.code === "READ_ERROR",
    );
    out({ ok: false, errors: loaded.errors }, "");
    if (!json) printIssues(io, loaded.errors);
    return io_error ? EXIT.usage : EXIT.invalid;
  }
  const { dashboard, hash } = loaded.value;

  switch (command) {
    case "validate": {
      const warnings = loaded.warnings;
      out(
        { ok: true, warnings, hash },
        `valid: ${file}${warnings.length ? ` (${warnings.length} warnings)` : ""}\n`,
      );
      if (!json) printIssues(io, warnings);
      return EXIT.ok;
    }
    case "inspect": {
      const summary = { hash, ...inspectDashboard(dashboard) };
      out(summary, humanSummary(summary));
      return EXIT.ok;
    }
    case "apply": {
      if (!extra) return usage("apply needs a commands file, or - for stdin.");
      let commands: Command[];
      try {
        const text = extra === "-" ? await io.stdin() : await readFile(extra, "utf8");
        const value = JSON.parse(text) as unknown;
        commands = (Array.isArray(value) ? value : [value]) as Command[];
      } catch (error) {
        return failed(`Cannot read commands from ${extra}: ${(error as Error).message}`);
      }
      if (o["expected-hash"] && o["expected-hash"] !== hash) {
        const errors = [
          issue(
            "REVISION_CONFLICT",
            `${file} changed since hash ${o["expected-hash"]}; it is now ${hash}. Re-inspect and retry.`,
            "",
          ),
        ];
        out({ ok: false, errors }, "");
        if (!json) printIssues(io, errors);
        return EXIT.invalid;
      }
      const dryRun = o["dry-run"] === true;
      const result = dashboard.transaction(commands, { dryRun });
      if (!result.ok) {
        out({ ok: false, errors: result.errors }, "");
        if (!json) printIssues(io, result.errors);
        return EXIT.invalid;
      }
      const target = o.out ?? file;
      const written = dryRun ? undefined : await saveDocument(target, result.document);
      out(
        {
          ok: true,
          dryRun,
          results: result.results,
          warnings: result.warnings,
          ...(written ? { file: target, hash: written } : { document: result.document }),
        },
        dryRun
          ? `${JSON.stringify(result.document, null, 2)}\n`
          : `applied ${commands.length} command${commands.length === 1 ? "" : "s"} to ${target}\n`,
      );
      if (!json) printIssues(io, result.warnings);
      return EXIT.ok;
    }
    case "query": {
      if (!extra) return usage("query needs a dataset id.");
      if (!o.gateway && !o.config)
        return usage("query needs --gateway <url> or --config <gateway.json>.");
      let variables: Record<string, unknown>;
      try {
        variables = parseVars(o.var ?? []);
      } catch (error) {
        return usage((error as Error).message);
      }
      let data: Awaited<ReturnType<typeof connectData>>;
      try {
        data = await connectData({
          gateway: o.gateway,
          token: io.env.TAULER_GATEWAY_TOKEN,
          config: o.config,
        });
      } catch (error) {
        return failed(`Cannot start the gateway: ${(error as Error).message}`);
      }
      if (!data) return usage("No data access.");
      try {
        const preview = await previewDataset(data.provider, dashboard.document, extra, {
          variables,
          limit: Number(o.limit ?? 20),
          ...(o.timeout ? { timeoutMs: Number(o.timeout) } : {}),
        });
        if (!preview.ok) {
          out(preview, "");
          if (!json) printIssues(io, preview.errors);
          return EXIT.data;
        }
        out(
          preview,
          humanTable(
            preview.fields.map((f) => f.name),
            preview.rows,
            preview.rowCount,
            preview.truncated,
          ),
        );
        return EXIT.ok;
      } finally {
        await data.close();
      }
    }
  }
  return EXIT.usage;
}

function parse(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      "dry-run": { type: "boolean" },
      "expected-hash": { type: "string" },
      out: { type: "string" },
      var: { type: "string", multiple: true },
      limit: { type: "string" },
      timeout: { type: "string" },
      gateway: { type: "string" },
      config: { type: "string" },
      "read-only": { type: "boolean" },
      policy: { type: "string" },
      "audit-log": { type: "string" },
      http: { type: "boolean" },
      host: { type: "string" },
      port: { type: "string" },
    },
  });
}

function humanSummary(s: ReturnType<typeof inspectDashboard> & { hash: string }): string {
  const lines = [`${s.title} (${s.id})`, `hash ${s.hash}`];
  if (s.pages.length) lines.push(`pages: ${s.pages.map((p) => `${p.id} "${p.title}"`).join(", ")}`);
  const vars = Object.entries(s.variables);
  if (vars.length)
    lines.push(
      `variables: ${vars.map(([id, v]) => `${id}: ${v.type}${v.multiple ? "[]" : ""}`).join(", ")}`,
    );
  lines.push("sources:");
  for (const [id, src] of Object.entries(s.sources))
    lines.push(`  ${id}  ${src.adapter}${src.connectionRef ? ` → ${src.connectionRef}` : ""}`);
  lines.push("datasets:");
  for (const [id, d] of Object.entries(s.datasets))
    lines.push(
      `  ${id}  from ${d.source}${d.variables.length ? `, uses ${d.variables.join(", ")}` : ""}${d.usedBy.length ? `, used by ${d.usedBy.join(", ")}` : ""}`,
    );
  lines.push("widgets:");
  for (const [id, w] of Object.entries(s.widgets))
    lines.push(
      `  ${id}  ${w.type}${w.dataset ? ` on ${w.dataset}` : ""}${w.page ? ` [${w.page}]` : ""}`,
    );
  if (s.warnings.length) lines.push(`${s.warnings.length} warnings (use --json for details)`);
  return `${lines.join("\n")}\n`;
}

function humanTable(
  columns: string[],
  rows: Record<string, unknown>[],
  total: number,
  truncated: boolean,
): string {
  const text = (v: unknown) =>
    v === null || v === undefined ? "∅" : typeof v === "object" ? JSON.stringify(v) : String(v);
  const widths = columns.map((c) =>
    Math.min(40, Math.max(c.length, ...rows.map((r) => text(r[c]).length))),
  );
  const line = (cells: string[]) =>
    cells
      .map((c, i) => c.slice(0, widths[i]).padEnd(widths[i] ?? 0))
      .join("  ")
      .trimEnd();
  return `${[line(columns), line(widths.map((w) => "-".repeat(w))), ...rows.map((r) => line(columns.map((c) => text(r[c]))))].join("\n")}\n${rows.length} of ${total} rows${truncated ? " (row limit reached)" : ""}\n`;
}
