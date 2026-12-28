# ADR-0004: Data adapter protocol

Status: Accepted (2026-12-14)

## Decision

- An adapter declares `id`, `capabilities`, `configSchema`, `querySchema`, and implements
  `connect`, `query`, optional `discover` and `disconnect`. All I/O takes an `AbortSignal`.
- Both schemas are any [Standard Schema](https://standardschema.dev), so an adapter's author picks the
  library (amended 2026-12-28; they had to be Zod schemas before).
- Queries are adapter-native (SQL, pipelines, JSON paths). No universal query language; common
  post-processing is the declarative transform list, executed by Tauler.
- Connection config comes from a host `ConnectionResolver(connectionRef)`, never from documents.
- Results are normalized to a columnar `DataFrame` with logical types. Plain arrays now; the shape
  matches Arrow so a later switch does not change the public API.
- The viewer depends only on `DatasetProvider.runDataset()`. The data engine implements it, and a
  host or a future gateway client can implement it directly.
- The engine owns timeouts, row limits, cancellation and connection reuse, so adapters stay small.

## Consequences

- Adding a source = one adapter object; editors and agents read its capabilities and query schema.
- Push-down of transforms to capable sources is future work; capabilities already declare it.

## Rejected

- SQL as the lingua franca (assumes every source is relational).
- Apache Arrow from day one: a sizeable dependency before any dataset needs it.
