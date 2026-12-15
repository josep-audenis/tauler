---
"@tauler/data": minor
"@tauler/react": minor
---

Filter, sort, limit, select and calculate transforms work on columns instead of row objects
(on 100,000 rows: filter 24 → 3 ms, sort 135 → 47 ms, calculate 95 → 37 ms). Filters and limits
now keep each field's type as it was rather than re-inferring it from the remaining rows. Tables
past 100 rows render only the rows in view.
