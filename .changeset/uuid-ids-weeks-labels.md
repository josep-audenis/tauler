---
"@tauler/core": minor
"@tauler/react": minor
---

- A dashboard's `id` may start with a digit, so any UUID works. Ids of sources, datasets, widgets,
  pages and variables still start with a letter.
- `date_trunc` also takes `'week'` (from Monday) and `'day'`.
- Dataset `fieldInfo` takes a `label` per field. The editor shows it instead of the field's name and
  gives it to the visuals the field is used in.

Older versions, including a gateway that is not updated, reject documents that use any of these.
