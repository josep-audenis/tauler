# Tauler: notes for coding agents and contributors

Tauler is a headless dashboard engine with a portable JSON document format, validated commands,
a data adapter protocol and React rendering. Read [ARCHITECTURE.md](ARCHITECTURE.md) before
structural changes and [ROADMAP.md](ROADMAP.md) for what is next.

## Commands

- `pnpm install` — fresh checkout or worktree.
- `docker compose up -d` then `TAULER_PG_URL=postgres://tauler:tauler@localhost:55432/tauler
  TAULER_MONGO_URL=mongodb://localhost:27018 pnpm test` — includes database integration tests
  (skipped when the variables are unset; CI always sets them).
- `pnpm check` — lint + typecheck + test + build. Must be green before you call anything done.
- `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format`, `pnpm dev` (Studio),
  `pnpm example` (viewer example), `pnpm test:e2e` (Playwright; stop other Studio dev servers first,
  Vite allows one per project).

## Package boundaries

- `packages/core`: no DOM, no React, no I/O, no Node-only APIs. Only dependency: zod.
- `packages/data`: no DOM, no React, no Node-only APIs (it runs in browsers). Adapters validate
  their own config and query and must pass `adapterContractProblems`.
- `packages/postgres`, `packages/mongodb`, `packages/gateway`: Node only. Database adapters must
  stay read-only (tests prove it against real servers); never return or log config values. The
  gateway loads them on demand (optional peers): never import them statically from it.
- `packages/agent`: no DOM, no Node built-ins (`"types": []`). Agent tools over the engines;
  never its own mutation or query logic.
- `packages/collab`: no DOM, no Node built-ins (`"types": []`). No transport, login or storage, and
  never its own mutation logic: changes go through the core engine. What reaches the hub is untrusted.
- `packages/mcp`: Node only. The MCP protocol is written here (no MCP SDK at runtime; the SDK's
  client is the test). Transports and the file host only; tools come from `@tauler/agent`.
- `packages/picture`: Node only, no dependency at runtime. `page/` is the viewer, built into
  `dist/page.html`: it may load nothing. Never turn off the browser's sandbox. Its tests start a
  browser only with `TAULER_BROWSER=<path of a Chrome, Edge or Chromium>`.
- `packages/cli`: Node only. Wraps the engines; `tauler mcp` is `@tauler/mcp`. Exit codes and
  `--json` output are public API.
- No new third-party runtime dependency without a decision record.
- `packages/react`: rendering only. No mutation logic; the editor (`src/editor`, entry
  `@tauler/react/editor`) only issues commands, and viewer code must never import it.
- Formatting options belong in the widget's Zod options schema with `.meta({ title, control })`;
  the editor's format pane is generated from it. Never hand-code a widget-specific form.
- Examples and apps use public package exports only. Needing an internal = missing public API.
- Import other packages by name; relative imports inside a package use `.js` extensions.

## Conventions

- Every document change goes through a command. Never mutate documents (they are frozen).
- New commands: Zod payload schema, `fail()` with a stable error code for bad targets, tests for
  success and failure, document in ARCHITECTURE.md if it adds a concept.
- Error codes are public API: add, never repurpose. Issues carry a JSON Pointer `path` and
  actionable `details` (e.g. `availableFields`).
- Schema change after a release: bump `SCHEMA_VERSION`, add a migration that keeps all content.
- Never put credentials or URLs in documents; never evaluate document content as code; render
  document text through React (no `dangerouslySetInnerHTML`).
- New dependency: check license, maintenance, size; record it in ADR-0006 or a new ADR.
- Changes to a published `@tauler/*` package need a changeset (`pnpm changeset`). Internal
  dependencies use `workspace:^` in `dependencies` and `peerDependencies`. Publish only with
  `pnpm release`, never `npm publish`.
- Keep docs truthful: planned is not implemented.

## Definition of done

Works through its public interface; tests for behaviour and failure paths; `pnpm check` green;
docs and roadmap updated; UI changes checked in a real browser (`pnpm dev`) and, for editor
workflows, covered by `tests/e2e`.
