# Security policy

Tauler is pre-release; no version is supported for production use yet.

Report vulnerabilities privately through GitHub's "Report a vulnerability" (security advisories)
on this repository rather than in public issues.

Security boundaries of the current code are described in
[ARCHITECTURE.md](ARCHITECTURE.md#security-boundaries). In short: dashboard documents are treated
as untrusted and validated; credentials live in host-provided connection resolvers, never in
documents; the gateway keeps them server-side, scrubs them from errors and only runs queries
against connections its operator configured; report variables reach queries only as typed
parameter values, never as query text. Run it with read-only database users and behind
a proxy that rate-limits before exposing it beyond a trusted network.
