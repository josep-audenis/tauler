---
"@tauler/core": minor
"@tauler/react": minor
---

Charts with tens of thousands of categories no longer block the page. Pie, funnel, waterfall, box plot, treemap,
sunburst and radar charts draw at most 1000 parts, and line, area, bar and scatter charts at most 1000 series; a
note under the chart says so. Formatting numbers is faster everywhere.

Treemaps now count what they leave out under the chart, as sunbursts do. A box plot with its axis limits the
wrong way round keeps its outliers. A measure of a `bin` transform called `<field>_from` or `<field>_to`
silently replaced that limit and is now an error, `MEASURE_NAME_TAKEN`.
