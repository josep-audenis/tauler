import { issue, type Result } from "./issues.js";
import { SCHEMA_VERSION } from "./schema.js";

type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;

/**
 * `migrations[n]` upgrades a version-n document to version n+1. Empty until the first format
 * change after release; each entry must keep every piece of content (never silently drop data).
 */
const migrations: Record<number, Migration> = {};

/** Upgrade a raw document to SCHEMA_VERSION. Does not validate beyond the version field. */
export function migrate(raw: unknown): Result<Record<string, unknown>> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      ok: false,
      errors: [issue("INVALID_DOCUMENT", "A dashboard document must be a JSON object.", "")],
    };
  }
  let doc = raw as Record<string, unknown>;
  const version = doc.schemaVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return {
      ok: false,
      errors: [
        issue(
          "INVALID_SCHEMA_VERSION",
          "schemaVersion must be a positive integer.",
          "/schemaVersion",
          { supported: SCHEMA_VERSION },
        ),
      ],
    };
  }
  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        issue(
          "UNSUPPORTED_SCHEMA_VERSION",
          `Document uses schema version ${version}; this Tauler supports up to ${SCHEMA_VERSION}. Upgrade Tauler.`,
          "/schemaVersion",
          { supported: SCHEMA_VERSION },
        ),
      ],
    };
  }
  for (let v = version; v < SCHEMA_VERSION; v++) {
    const step = migrations[v];
    if (!step) {
      return {
        ok: false,
        errors: [
          issue("MISSING_MIGRATION", `No migration from schema version ${v}.`, "/schemaVersion"),
        ],
      };
    }
    doc = { ...step(doc), schemaVersion: v + 1 };
  }
  return { ok: true, value: doc, warnings: [] };
}
