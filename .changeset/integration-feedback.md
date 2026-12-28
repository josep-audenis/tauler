---
"@tauler/core": minor
"@tauler/data": minor
"@tauler/react": minor
"@tauler/agent": minor
"@tauler/gateway": minor
"@tauler/postgres": minor
"@tauler/mongodb": minor
---

What a product that embeds Tauler asked for:

- **Group on the visual.** A channel takes a `timeUnit` (year, quarter, month, week, day) for dates and an
  `aggregate` for measures, so one dataset feeds charts with different groups. The editor has a select for each.
- **Click ranges.** `interactions.click.endVariable` gets the end of what is clicked: a click on "2026-Q2" sets its
  first and last day.
- **Cross-filter in one step.** `crossFilterCommands`, and "Filter other visuals" in the editor. Fields match by
  `fieldInfo.origin` when datasets name them differently.
- **Filters.** `between`, `isEmpty` and `notEmpty`, and `null` in lists, also in PostgreSQL and MongoDB.
- **Relative defaults.** A date variable's `default` can be the start or end of a period such as `last-month`.
- **Field formats.** `fieldInfo.format` applies wherever a visual has no format of its own.
- **Slicers** offer every value even when their own variable filters their dataset, and rows without a value can
  be picked when the variable is a list.
- **Table pages** with `pageSize`.
- **`createAutosave`** in `@tauler/react/editor`: one save at a time, on top of a version, with its state.
- **`canEditWidgets`** permission, so people can be allowed to arrange a report but not change its visuals.
- **Adapters** take schemas of any library with the Standard Schema interface, and a `queryGuide` for agents.
  `starterDocument` makes a document from what a source contains.

Filters on MongoDB dates also match when the value is ISO text. In the editor, a new filter step starts as "is
not empty" instead of "has a value".

Older versions, including a gateway that is not updated, reject documents that use any of these.
