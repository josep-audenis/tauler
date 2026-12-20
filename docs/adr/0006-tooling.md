# ADR-0006: Tooling

Status: Accepted (2026-12-14)

## Decision

- pnpm workspaces (no Turborepo until build times justify it).
- TypeScript strict (+ `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), NodeNext modules,
  `tsc` builds per package; `@tauler/source` export condition for source resolution in dev.
- **Biome** for lint and format instead of ESLint + Prettier: one fast tool, one config, same choice
  as the sibling project Foli.
- Vitest (unit, component with jsdom, property-based with fast-check). Playwright (Apache-2.0)
  drives Studio workflows end to end in Chromium (`tests/e2e`, `pnpm test:e2e`).
- GitHub Actions runs `pnpm check` (lint, typecheck, test, build).
- **Changesets** (`@changesets/cli`, MIT, dev only) versions and publishes the `@tauler/*`
  packages as one fixed group, through `pnpm publish` so `workspace:` ranges and
  `publishConfig.exports` are rewritten. `.github/workflows/release.yml` publishes from `main` with
  npm trusted publishing (OIDC, provenance) instead of a stored token.
- License: the repository was initialised with **MIT**, kept for now (the project brief proposed
  Apache-2.0; both are permissive and compatible with all current dependencies, Apache-2.0 adds an
  explicit patent grant). Changing it is the maintainer's call and should happen before the first
  external contribution.

## Dependencies (runtime)

| Package      | License    | Why                                                         |
| ------------ | ---------- | ----------------------------------------------------------- |
| zod 4        | MIT        | Runtime validation + JSON Schema export from one definition |
| echarts 6    | Apache-2.0 | Mature charting, tree-shakable, SVG/canvas                  |
| react (peer) | MIT        | Viewer components                                           |

## Bundled data

| Data                                                              | License       | Why                                |
| ----------------------------------------------------------------- | ------------- | ---------------------------------- |
| Natural Earth 5.1.2, 1:50m countries, in `@tauler/react`'s `dist` | Public domain | Default borders of the map widgets |

`packages/react/scripts/build-world-map.mjs` makes `src/worldMapData.ts` from the source, pinned by
version and hash. It simplifies the borders with mapshaper (MPL-2.0), a tool run by hand and not
shipped, and adds codes and aliases per country. Chosen over the `world-atlas` npm package, which has
the same borders without ISO letter codes, and at 1:110m lacks small countries such as Singapore and
Malta. The map loads on demand, apart from the charts; hosts replace it with `mapRenderers()`.

Deferred until needed: DuckDB, Apache Arrow, Fastify, Commander, MCP SDK, react-grid-layout,
Zustand (engine subscriptions + `useSyncExternalStore` cover current needs).
