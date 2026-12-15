---
"@tauler/core": minor
"@tauler/data": minor
"@tauler/react": minor
"@tauler/postgres": minor
---

New `countDistinct` aggregate (pushed down to PostgreSQL), `date_trunc()` and `quarter()`
expression functions for grouping by year, quarter or month, a `top` transform that keeps the top
N rows and merges the rest into "Other", and a case-insensitive `contains` operator for filters
and colour rules (which now also match text with `eq`). The editor's step builder and options form
support them.
