---
"@tauler/react": minor
---

Add a ribbon to the editor: Home formats the selected visual, Insert adds pages and visuals, and
Design sets the theme. It shows by default; pass `ribbon={false}` to `DashboardEditor` to hide it,
or your own tabs built from `defaultRibbonTabs` and `ribbonItems`.

Clicking a visual now focuses it, so a value being typed in a panel is kept and the keyboard
shortcuts work right away. Ctrl+Z also works straight after deleting a visual.
