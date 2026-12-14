import type { z } from "zod";

/**
 * A structured, actionable problem report. Agents rely on `code` and `path` to self-correct,
 * so codes are stable API: add new ones, never repurpose old ones.
 */
export interface TaulerIssue {
  code: string;
  message: string;
  /** JSON Pointer (RFC 6901) into the document or command payload. */
  path: string;
  severity: "error" | "warning";
  details?: Record<string, unknown>;
}

export type Result<T> =
  { ok: true; value: T; warnings: TaulerIssue[] } | { ok: false; errors: TaulerIssue[] };

export function issue(
  code: string,
  message: string,
  path: string,
  details?: Record<string, unknown>,
  severity: TaulerIssue["severity"] = "error",
): TaulerIssue {
  return details ? { code, message, path, severity, details } : { code, message, path, severity };
}

/** Escape one JSON Pointer segment (RFC 6901). */
export function pointer(...segments: (string | number)[]): string {
  return segments.map((s) => `/${String(s).replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");
}

export function fromZodError(
  error: z.ZodError,
  basePath = "",
  code = "SCHEMA_VIOLATION",
): TaulerIssue[] {
  return error.issues.map((i) =>
    issue(
      code,
      i.message,
      basePath + pointer(...i.path.map((p) => (typeof p === "symbol" ? String(p) : p))),
      {
        zodCode: i.code,
      },
    ),
  );
}

/** Thrown inside command handlers; the engine converts it to a failed result. */
export class CommandError extends Error {
  constructor(readonly issues: TaulerIssue[]) {
    super(issues.map((i) => i.message).join("; "));
    this.name = "CommandError";
  }
}

export function fail(
  code: string,
  message: string,
  path: string,
  details?: Record<string, unknown>,
): never {
  throw new CommandError([issue(code, message, path, details)]);
}
