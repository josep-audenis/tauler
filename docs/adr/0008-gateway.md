# ADR-0008: Gateway serves the DatasetProvider protocol; credentials stay server-side

Status: Accepted (2026-12-14)

## Context

Browsers must not hold database credentials, and databases are often unreachable from them. The
viewer and editor already depend only on `DatasetProvider` (`runDataset`, `describeSource`).

## Decision

- `@tauler/gateway` is a Fastify app exposing that interface over HTTP; `createHttpProvider` in
  `@tauler/data` is its client. Requests carry the whole dashboard document (small, validated
  with `parseDashboard`), so no server-side document store is needed.
- Connections are named in the gateway's config (secrets as `{"$env": "VAR"}`). A source runs
  only if its `connectionRef` exists there and is configured for the same adapter. Documents
  choose queries, never destinations or credentials.
- Defence in depth per adapter: PostgreSQL in a READ ONLY transaction with single-statement
  wrapping and a pushed-down `LIMIT`; MongoDB with write/JavaScript operators rejected at any
  depth; REST pinned under a base URL without redirects. Operators should still connect as
  read-only database users.
- Every error is scrubbed of strings taken from connection configs (and URL passwords/users).
  Logs record method, URL and status only.
- Auth is a hook (`authorize(request, action)`), called with the connection being used, so hosts
  can plug in their identity provider and per-connection rules. The CLI offers bearer tokens and
  allows no auth only on loopback.
- Database adapters are separate packages (`@tauler/postgres`, `@tauler/mongodb`) so browser
  bundles never pull drivers; the gateway depends on them.

## Consequences

- Viewers, editors and agents switch from local adapters to a gateway by swapping the provider.
- Clients send queries, so the gateway's protection is the adapter rules plus database
  permissions, not a query allowlist. A "saved queries only" mode can be added for stricter
  deployments.
- Rejected: a separate query service per database (more moving parts), GraphQL (no benefit for a
  two-call protocol), Fastify plugins for CORS/auth (a few lines each; fewer dependencies).
