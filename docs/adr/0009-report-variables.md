# ADR-0009: Report variables are typed JSON values bound into native queries

Status: Accepted (2026-12-14)

## Context

Report features (slicers, cross-filtering, global filters) need a value chosen at view time to
reach every dataset that depends on it. Datasets keep native queries (ADR-0004), so filtering
cannot be a Tauler query language, and splicing user input into SQL or pipelines would be an
injection hole.

## Decision

- The document declares **variables** (`variables: { id: { type, multiple?, default? } }`). Their
  current values are runtime state held by the viewer or host, not stored in the document.
- A dataset refers to a variable with `{ "$var": "id" }` replacing a **whole JSON value** inside
  its `query` or a filter transform's `value`. Binding replaces that node with the value; it never
  builds strings. For SQL this means parameters (`params: [{ "$var": "region" }]` with
  `$1::text[] is null or region = any($1)`); for MongoDB a pipeline value; for REST a query
  parameter (lists comma-joined, `null` left out).
- Values are checked against the declared type (scalars only, or lists of scalars when
  `multiple`) wherever they enter: the engine (`resolveVariables`), so the gateway rejects bad
  values with `INVALID_VARIABLE_VALUE`, and the viewer, which ignores invalid runtime values.
  Objects are never valid values, so a variable cannot inject MongoDB operators.
- **Unset** (`null`, or `[]` for lists) means "no filter": filter transforms bound to it are
  dropped and adapters receive `null`.
- Dependencies are derived, not declared: `datasetVariables(dataset)` lists the variables a
  dataset uses, and the viewer keys each dataset's run on its definition plus those values, so a
  slicer reruns only the datasets it affects.
- Slicers declare their target through an option marked `control: "variable"`; click interactions
  live in `widget.interactions.click { variable, channel }`. Both are reference-checked
  (`UNKNOWN_VARIABLE`), and removing a variable in use fails.

## Consequences

- Filtering works with every adapter and keeps native queries native; query authors decide how
  `null` behaves.
- No expression language and no string templating: a variable cannot change a query's structure
  (dynamic column or table names are out of scope).
- Pages, variables and interactions are optional document sections, so phase-5 documents stay
  valid with the same `schemaVersion: 1`.
