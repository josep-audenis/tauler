# Performance

## Bundle

The viewer loads the chart library (ECharts) on demand, with the first chart, so pages that show
only KPIs, tables or text never download it. For the basic example (Vite production build):

| Chunk                                 | Minified | Gzip   |
| ------------------------------------- | -------- | ------ |
| App, React and Tauler (loaded first)  | 394 kB   | 122 kB |
| ECharts (loaded with the first chart) | 575 kB   | 196 kB |

Before this split, everything was one 968 kB (318 kB gzip) file.

## Transforms

Transforms that are not pushed down to the database run in memory. `pnpm bench` measures them on
100,000 rows, the engine's default row limit. Median of 15 runs on one development machine
(Windows 11, Node 25.3); compare runs on the same machine, not these numbers:

| Transform                       | Time   |
| ------------------------------- | ------ |
| filter                          | 54 ms  |
| sort (two keys)                 | 295 ms |
| aggregate (group by two fields) | 62 ms  |
| calculate                       | 168 ms |
| join (with a 5,000-row dataset) | 177 ms |

For larger data, filter and aggregate in the source: in your SQL or pipeline, or with transforms
that the [PostgreSQL and MongoDB adapters push down](./data#push-down).
