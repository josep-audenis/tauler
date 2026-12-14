# ADR-0011: Calculated fields, joins and push-down without a second engine

Status: Accepted (2026-12-14)

## Context

Reports need derived values (margin, ratios, labels), data combined across sources (orders in
PostgreSQL, customers in MongoDB or a CSV), and filters and aggregations done by the database
instead of in the browser or gateway. Documents are untrusted: they must not run code.

## Decision

- **`calculate` transform** `{ as, expression }` with a small expression language, parsed by a
  hand-written recursive-descent parser into an AST and evaluated by walking it. Fields
  (`revenue`, `[unit price]`), literals, `+ - * / %`, comparisons, `and/or/not`, and a fixed
  function list (`if`, `coalesce`, `round`, `concat`, `year`, …; `EXPRESSION_FUNCTIONS`). No
  `eval`/`Function`, no property access, no loops; function names resolve against own properties
  only; length (2000) and nesting depth (64) are capped. SQL-like semantics: nulls propagate,
  division by zero is null, results are never NaN or ±Infinity. Expressions are validated with
  the document (`INVALID_EXPRESSION` with the character position).
- **`join` transform** `{ dataset, on: [{ left, right }], how?: inner|left, fields? }`: the engine
  runs the other dataset (any source, same variables and cancellation, in parallel with this
  one's query) and hash-joins in memory. Null keys never match. Colliding names get the other
  dataset's id as a suffix. Output is capped at the engine's row limit (`JOIN_TOO_LARGE`).
  Cycles are a validation error (`JOIN_CYCLE`) and are also stopped at run time; removing a
  dataset other datasets join is refused. The viewer reruns a dataset when a dataset it joins or
  any of their variables change (`datasetInputs`).
- **Push-down:** adapters may implement `pushDown(query, transforms) → { query, consumed }` to fold
  the _leading_ transforms into the native query; the engine runs the rest in memory. It must
  return the same rows the in-memory transforms would, so each adapter stops at the first
  transform whose database meaning differs. PostgreSQL wraps the dataset SQL in a subquery
  (`where`, `select` list or `group by` with sum/avg/min/max/count, `order by`, `limit`), with
  values as parameters and identifiers quoted. MongoDB appends `$match`, `$project`, `$sort`
  (helper keys keep nulls last) and `$limit`, only for plain top-level field names and scalar
  values, so a transform cannot smuggle operators in. Equivalence tests run each case both ways
  against live databases.

## Consequences

- No DuckDB yet. It would add a large native/WASM dependency to the gateway and the browser for
  something an in-memory hash join covers at current result sizes (the engine row limit applies
  to each side and to the output). It stays the upgrade path when profiling shows big joins.
- Push-down changes what the database sees, not what the report shows. String ordering and
  equality follow the database's collation where the source does the sort; datasets sorted in
  memory compare by code point.
- Calculated fields cannot be pushed down yet (they would need a translator per dialect); a
  `calculate` ends push-down, and transforms after it run in memory.
- Field-name mistakes in pushed transforms surface from the database: PostgreSQL fails the query
  (`QUERY_FAILED`, "column … does not exist"); MongoDB, being schemaless, treats a missing field
  as null, so a mistyped filter returns no rows instead of `INVALID_FIELD_REFERENCE`.
