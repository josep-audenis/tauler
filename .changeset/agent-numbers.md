---
"@tauler/agent": minor
"@tauler/data": minor
"@tauler/react": patch
---

Agents can read the numbers a dashboard shows. `read_dashboard` gives, for each visual of a page, the values it draws: a
KPI with the period before and its target, every bar, slice and cell, the ranges of a histogram, the quartiles of a
box plot, and the totals a matrix or a waterfall adds. It needs no browser, takes the same `page`, `widget` and
`variables` as `view_dashboard`, and says why a visual shows nothing. Denying `preview_dataset` in a policy denies it.

`visualValues` in `@tauler/data` does the same for one widget in your own code. `groupRows` and `periodWindows` moved
there; `@tauler/react` still exports both.
