# Contributing

Thanks for your interest. Tauler is early; issues describing use cases are as valuable as code.

By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md). Ask questions in
[Discussions](https://github.com/josep-audenis/tauler/discussions); open an issue for bugs and
concrete feature requests; report vulnerabilities as described in [SECURITY.md](SECURITY.md).

1. `pnpm install`, then `pnpm check` to confirm a green baseline.
2. Read [AGENTS.md](AGENTS.md) (conventions) and [ARCHITECTURE.md](ARCHITECTURE.md).
3. Keep changes focused; add tests for behaviour and failure paths.
4. Significant design changes get an ADR in `docs/adr/`.
5. Open a pull request with `pnpm check` passing. If it changes a published `@tauler/*` package,
   add a changeset (`pnpm changeset`).

## Docs site and benchmarks

- `pnpm dev:site` serves the landing page, guides and interactive demo at
  `http://127.0.0.1:5175` with live reload. VitePress proxies `/playground/` to Studio on port
  5177. For just the landing page and guides, use `pnpm --filter @tauler/docs dev`.
  `pnpm build:site` builds them with the playground (Tauler Studio) under `/playground/`; the
  Cloudflare Pages project `tauler` builds and deploys that on every push to `main`.
- `pnpm bench` times the in-memory transforms on 100k rows. Compare runs on the same machine.

## Releasing

All `@tauler/*` packages share one version. To release:

1. On a branch, run `pnpm version-packages`: it turns the pending changesets into version bumps
   and changelog entries. Open a pull request with the result and merge it.
2. Run the Release workflow from the Actions tab (it only runs by hand). It refuses while
   changesets are pending, publishes every version not yet on npm with provenance, and pushes
   the release tags.

Always publish with pnpm (`pnpm release`), never `npm publish`: npm would ship `workspace:`
ranges and source `exports`.

One-time setup, by a maintainer:

1. Create the `tauler` organisation on npmjs.com.
2. First publish from a local machine, since trusted publishing can only be configured for
   packages that exist: `npm login`, then `pnpm release`.
3. For each package on npmjs.com, add a trusted publisher: GitHub Actions, repository
   `josep-audenis/tauler`, workflow `release.yml`, no environment, permission "npm publish" only.

Adding a package: npm adds a trusted publisher only to a package that exists, and drops one that has
not published anything within 2 days. So, once the version pull request is merged:

1. Publish an empty `0.0.0` by hand: `npm login`, then `npm publish --access public` in a folder
   outside this repository that holds only a `package.json` with `name`, `version` and `description`.
2. Add the trusted publisher to it, as in step 3 above.
3. Run the Release workflow within 2 days. It publishes the real version with the other packages.

When a release looks stuck:

- A version just published can take a few minutes to show in `npm view` and on npmjs.com; the
  workflow can be re-run safely, it skips versions already on npm.
- A publish may be held as **staged**, waiting for a maintainer to approve it on npmjs.com. A
  re-run then fails with `E409 … Cannot publish over previously staged version`: approve it.
- `E404 Not Found - PUT` on publish means npm did not accept the credentials: no trusted publisher
  for that package (in CI), or not logged in (`npm whoami`, locally).
