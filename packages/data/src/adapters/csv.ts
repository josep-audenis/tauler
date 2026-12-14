import { z } from "zod";
import { defineAdapter } from "../adapter.js";
import { type DataFrame, fromRows, type Row } from "../frame.js";
import { JSON_MAX_BYTES } from "./json.js";

const ConfigSchema = z.union([
  z.strictObject({ text: z.string(), delimiter: z.enum([",", ";", "\t", "|"]).optional() }),
  z.strictObject({ url: z.string().min(1), delimiter: z.enum([",", ";", "\t", "|"]).optional() }),
]);
export type CsvConfig = z.infer<typeof ConfigSchema>;

/** RFC 4180 parsing: quoted fields, "" escapes, CR/LF/CRLF line ends, delimiters inside quotes. */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // strip BOM (Excel exports)
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

/** The candidate delimiter that splits the first line into the most fields. */
export function detectDelimiter(text: string): string {
  const firstLine = text.slice(0, text.search(/\r|\n|$/));
  let best = ",";
  let bestCount = 0;
  for (const d of [",", ";", "\t", "|"]) {
    const count = parseCsv(firstLine, d)[0]?.length ?? 0;
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

const DOT_NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const COMMA_NUMBER = /^-?\d+(,\d+)?$/;

/**
 * Turn text cells into typed values per column: numbers, booleans, empty → null; everything else
 * stays a string (ISO dates are recognised later by type inference). Comma decimals ("1,5") are
 * read only for ';'-separated files, where they are the norm and cannot clash with the delimiter.
 */
function typedColumn(values: string[], delimiter: string): unknown[] {
  const present = values.filter((v) => v.trim() !== "");
  const allDot = present.length > 0 && present.every((v) => DOT_NUMBER.test(v.trim()));
  const allComma =
    !allDot &&
    delimiter === ";" &&
    present.length > 0 &&
    present.every((v) => COMMA_NUMBER.test(v.trim()));
  const allBool = present.length > 0 && present.every((v) => /^(true|false)$/i.test(v.trim()));
  return values.map((raw) => {
    const v = raw.trim();
    if (v === "") return null;
    if (allDot) return Number(v);
    if (allComma) return Number(v.replace(",", "."));
    if (allBool) return v.toLowerCase() === "true";
    return raw;
  });
}

export function csvToFrame(
  text: string,
  delimiter = detectDelimiter(text),
  maxRows = Number.POSITIVE_INFINITY,
): DataFrame {
  const [header = [], ...body] = parseCsv(text, delimiter);
  const names = header.map((h, i) => h.trim() || `column${i + 1}`);
  const rows = body.slice(0, maxRows);
  const columns = names.map((_, c) =>
    typedColumn(
      rows.map((r) => r[c] ?? ""),
      delimiter,
    ),
  );
  const objects: Row[] = rows.map((_, r) =>
    Object.fromEntries(names.map((n, c) => [n, columns[c]?.[r] ?? null])),
  );
  return fromRows(
    objects,
    names.map((name) => ({ name, type: "string", nullable: true })),
  );
}

/**
 * CSV files: inline text (e.g. a file the user picked in the browser) or a URL from host config.
 * The first row is the header. One table per file, so the query is empty.
 */
export const csvAdapter = defineAdapter({
  id: "csv",
  displayName: "CSV",
  capabilities: {
    schemaDiscovery: true,
    nativeQueries: false,
    filtering: false,
    aggregation: false,
    pagination: false,
    streaming: false,
  },
  configSchema: ConfigSchema,
  querySchema: z.strictObject({}),
  async connect(config: CsvConfig, { signal }) {
    let text: string;
    if ("text" in config) text = config.text;
    else {
      const response = await fetch(config.url, { signal });
      if (!response.ok) throw new Error(`Fetching CSV failed: HTTP ${response.status}.`);
      text = await response.text();
    }
    if (text.length > JSON_MAX_BYTES) throw new Error(`CSV exceeds ${JSON_MAX_BYTES} bytes.`);
    return { text, delimiter: config.delimiter ?? detectDelimiter(text) };
  },
  async discover({ text, delimiter }) {
    const frame = csvToFrame(text, delimiter);
    return {
      collections: [{ name: "rows", query: {}, fields: frame.fields, rowCount: frame.rowCount }],
    };
  },
  async query({ text, delimiter }, _query, { maxRows }) {
    return csvToFrame(text, delimiter, maxRows);
  },
});
