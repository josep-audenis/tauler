# ADR-0003: Command-based mutations with snapshot history

Status: Accepted (2026-12-14)

## Decision

- Every change is a serializable command `{ type, payload }` with a Zod payload schema. Unknown
  commands, bad payloads and missing targets return structured issues; nothing throws to callers.
- `transaction(commands)` applies all commands to a cloned draft, validates the final draft once,
  and commits it as one undo step, or commits nothing.
- History stores immutable (deep-frozen) document snapshots, bounded by `HISTORY_LIMIT`.
- Update commands use RFC 7386 JSON Merge Patch.
- `expectedRevision` (optimistic concurrency) and `dryRun` (preview, then apply) are part of the
  execute options from the start, because agent workflows need both.

## Consequences

- Undo is trivially correct and needs no per-command inverse.
- Each commit clones and re-validates the whole document: cheap for dashboards (kilobytes), to be
  benchmarked before any optimisation.
- Commands are the future wire format for CLI, MCP and collaboration.

## Rejected

- Inverse operations per command: more code, more bugs, no benefit at current document sizes.
- Raw JSON Patch as the public mutation API: bypasses intent-level validation (e.g.
  `REFERENCE_IN_USE`) and gives agents worse errors. A validated JSON Patch command may be added later
  for interoperability.
- Immer: a dependency for what `structuredClone` + a final freeze already provide.
