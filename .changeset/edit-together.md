---
"@tauler/collab": minor
"@tauler/core": minor
"@tauler/react": minor
---

Several people can edit one dashboard at once, with the new package **`@tauler/collab`**.

- `createHub(dashboard)` on your server puts everyone's changes in order. `joinDashboard` gives each page a dashboard
  that follows it, for `<DashboardEditor>` or your own code. You bring the transport, the login and the storage.
- Undo takes back only a person's own changes, and leaves alone what others have changed since.
- After a lost connection, what was missed comes in and what was changed meanwhile goes out.
- `<DashboardEditor>` outlines what the others have selected, with their names (`peers`), and tells you what is selected
  (`onSelectionChange`).

In `@tauler/core`, `newId` chooses the ids of what is added without one: an option of `createDashboard` and
`openDashboard`, and a function of every dashboard.
