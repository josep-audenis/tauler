# ADR-0001: Framework-first architecture

Status: Accepted (2026-12-14)

## Context

Tauler must be embeddable (viewer, editor), scriptable (SDK, CLI) and agent-operable (MCP). Products
that start as an application and extract a framework later tend to leak app assumptions (state
stores, routing, auth) into the engine.

## Decision

- A pnpm monorepo of packages with one-way dependencies: `core` (headless, no DOM) ← `data` ←
  `react`. Applications (`examples/*`, later `apps/studio`) use only public package exports.
- Start with three packages, not the dozen in the long-term plan. Split a package only when a
  consumer needs part of it without the rest (e.g. `editor` apart from `react` to keep the viewer
  light). Widget metadata lives in `core` for now instead of a separate `widgets` package.
- Every interface (UI, SDK, CLI, MCP, HTTP) uses the same command engine; none implements its own
  mutation logic.

## Consequences

- The example app proves the public API is sufficient; anything it needs that is not exported is a
  missing API, not a reason to import internals.
- Fewer packages to version and publish early; some will be split later (a non-breaking change for
  consumers if re-exported).

## Rejected

- Single app package with internal modules: fast to start, expensive to untangle.
- Package-per-concept from day one (schema, widgets, transforms, themes…): empty boundaries with no
  consumer to validate them.
