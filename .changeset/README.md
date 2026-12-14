# Changesets

Every pull request that changes a published `@tauler/*` package adds a changeset:

```sh
pnpm changeset
```

All `@tauler/*` packages share one version (`fixed` in `config.json`). See
[CONTRIBUTING.md](../CONTRIBUTING.md#releasing) for how releases are cut.
