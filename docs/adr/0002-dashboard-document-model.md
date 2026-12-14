# ADR-0002: Dashboard document model

Status: Accepted (2026-12-14)

## Decision

- A dashboard is one JSON document validated by a Zod schema in `@tauler/core`, exported as JSON
  Schema for other languages and agents.
- `schemaVersion` is an **integer** (1, 2, …) with linear migrations. Semver adds nothing for a data
  format that only moves forward; an integer makes "which migrations to run" trivial.
- Sources, datasets and widgets are **objects keyed by id**, not arrays: uniqueness by construction,
  stable JSON Pointers, smaller Git diffs. Display order comes from the layout.
- **Strict objects**: unknown keys are errors (typos fail loudly). Type-specific configuration goes
  in `widget.options`, validated by the widget definition.
- **No credentials or URLs** in documents: sources carry `adapter` + `connectionRef`, resolved by
  the host.
- Visual semantics use Vega-Lite-style encodings (field + nominal/ordinal/quantitative/temporal),
  not a chart library's configuration.
- Integrity rules the schema cannot express (references, layout bounds/overlap, one layout item per
  widget) are checked on every parse and every commit.
- Unknown widget types are preserved with a warning, not rejected, so documents survive
  environments without a custom widget.

## Consequences

- Each schema change after release needs a version bump and a migration that keeps all content.
- Variables, filters, interactions and refresh policies are not in v1; they are additive.

## Rejected

- Array of widgets with `id` fields (prompt sketch): needs duplicate checks and index-based paths.
- Loose objects with passthrough: silently keeps typos, which defeats agent self-correction.
