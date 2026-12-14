# Contributing

Thanks for your interest. Tauler is early; issues describing use cases are as valuable as code.

1. `pnpm install`, then `pnpm check` to confirm a green baseline.
2. Read [AGENTS.md](AGENTS.md) (conventions) and [ARCHITECTURE.md](ARCHITECTURE.md).
3. Keep changes focused; add tests for behaviour and failure paths.
4. Significant design changes get an ADR in `docs/adr/`.
5. Open a pull request with `pnpm check` passing. If it changes a published `@tauler/*` package,
   add a changeset (`pnpm changeset`).

## Docs site and benchmarks

- `pnpm --filter @tauler/docs dev` serves the docs (`apps/docs`, VitePress) with live reload.
  `pnpm build:site` builds them with the playground (Tauler Studio) under `/playground/`; the
  Cloudflare Pages project `tauler` builds and deploys that on every push to `main`.
- `pnpm bench` times the in-memory transforms on 100k rows. Compare runs on the same machine.

## Releasing

All `@tauler/*` packages share one version. On every push to `main`, the Release workflow opens or
updates a "Version Packages" pull request from the pending changesets; merging it publishes the new
versions to npm with provenance. Always publish with pnpm (`pnpm release`), never `npm publish`:
npm would ship `workspace:` ranges and source `exports`.

One-time setup, by a maintainer:

1. Create the `tauler` organisation on npmjs.com.
2. First publish from a local machine, since trusted publishing can only be configured for
   packages that exist: `npm login`, then `pnpm release`.
3. For each package on npmjs.com, add a trusted publisher: GitHub Actions, repository
   `josep-audenis/tauler`, workflow `release.yml`.
4. In the GitHub repository settings, allow GitHub Actions to create pull requests.
