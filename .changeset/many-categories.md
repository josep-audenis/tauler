---
"@tauler/core": minor
"@tauler/react": minor
---

Charts with tens of thousands of categories draw in a fraction of a second instead of several. Pie, funnel, waterfall, box plot, treemap,
sunburst and radar charts draw at most 1000 parts, and line, area, bar and scatter charts at most 1000 series,
and pin maps the pins of 1000 groups; a note under the chart says so. The option builders have the same limits,
without the note. Pies, waterfalls, treemaps and sunbursts draw the others as one, "500 more". A bar chart with the
same ID column as category and as series is still slow. Formatting numbers is faster everywhere.

Treemaps now count what they leave out under the chart, as sunbursts do. A box plot with its axis limits the
wrong way round keeps its outliers. A measure of a `bin` transform called `<field>_from` or `<field>_to`
silently replaced that limit and is now an error, `MEASURE_NAME_TAKEN`.
