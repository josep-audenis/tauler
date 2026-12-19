# Performance

## Bundle

The viewer loads the chart library (ECharts) on demand, with the first chart, so pages that show
only KPIs, tables, timelines or text never download it. For the basic example (Vite production build):

| Chunk                                 | Minified | Gzip   |
| ------------------------------------- | -------- | ------ |
| App, React and Tauler (loaded first)  | 468 kB   | 144 kB |
| ECharts (loaded with the first chart) | 717 kB   | 244 kB |
| Maps (loaded with the first map)      | 41 kB    | 14 kB  |
| World borders (same)                  | 161 kB   | 53 kB  |

Before this split, everything was one 968 kB (318 kB gzip) file. Splitting ECharts further, per
chart type, was measured and not kept: most of it is a core every chart needs, so a dashboard with
an axis chart would save 3 to 12 kB gzip and one using every type would load more, in about 25
files. Loading only the funnel, treemap, heatmap and radar charts apart was measured too: it saves
about 25 kB gzip for dashboards without them and costs about 5 kB for dashboards with them.

Maps are apart because of their borders. Splitting them from ECharts makes bundlers load it as two
files, which adds about 5 kB gzip to dashboards with charts but no map.

## Tables

Tables show up to `maxRows` rows (200 by default, up to 10,000). Past 100 rows they render only
the rows in view, plus a few either side, and render more as you scroll, so a 10,000-row table
costs about as much as a short one. Screen readers get the full row count (`aria-rowcount`).

Timelines work the same way, without a limit on rows.

## Transforms

Transforms that are not pushed down to the database run in memory. Filter, sort, limit, keep
fields, calculated fields and ranges work on the columns directly; rename, aggregate and join go through
row objects. `pnpm bench` measures them on 100,000 rows, the engine's default row limit. Median of
15 runs on one development machine (Windows 11, Node 25.3), before and after the column-based
rewrite (v0.6); compare runs on the same machine, not these numbers:

| Transform                       | v0.5   | v0.6   |
| ------------------------------- | ------ | ------ |
| filter                          | 24 ms  | 3 ms   |
| sort (two keys)                 | 135 ms | 47 ms  |
| aggregate (group by two fields) | 34 ms  | 36 ms  |
| calculate                       | 95 ms  | 37 ms  |
| join (with a 5,000-row dataset) | 96 ms  | 99 ms  |

For larger data, filter and aggregate in the source: in your SQL or pipeline, or with transforms
that the [PostgreSQL and MongoDB adapters push down](./data#push-down).
