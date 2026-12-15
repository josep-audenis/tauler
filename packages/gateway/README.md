# @tauler/gateway

Server for [Tauler](https://github.com/josep-audenis/tauler) that runs dashboard datasets so database credentials never reach
browsers: HTTP API, token auth with per-connection hooks, error redaction, CORS allowlist, and
REST, JSON and CSV connections. PostgreSQL and MongoDB come from their own packages: install the
ones your connections use, in the same project. Node ≥ 20.19.

```sh
npm install @tauler/gateway @tauler/postgres   # and/or @tauler/mongodb
npx tauler-gateway --help
```

See the [repository](https://github.com/josep-audenis/tauler) and the [gateway example](https://github.com/josep-audenis/tauler/tree/main/examples/gateway). MIT licence.
