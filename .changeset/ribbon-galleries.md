---
"@tauler/react": minor
---

A ribbon with pictures, and more room for the canvas in the editor:

- **Insert** shows every visual with its picture, grouped by what it is for, and all of them at once under "All
  visuals". Click one, or drag it onto the canvas.
- **Visual**, a new tab while a visual is selected, changes its type, title, description, dataset and fields.
- **Design** has themes to choose from. They change the colours and keep fonts, spacing and corners.
- **The side panels now start closed.** The ribbon's Data and Settings buttons open them. In an editor of up to 900
  pixels wide they float over the canvas, one at a time. Pass `panels` to `DashboardEditor` to start with both open,
  as before. With `ribbon={false}` they always show.

A visual dropped on another one now pushes it down, as when it is moved there; it was refused.

For ribbons of your own: `RibbonTab.when` shows a tab only while it applies, `RibbonDropdown` opens a panel from a
large button, and `VisualIcon` is exported. `RibbonContext` has three new required fields, `datasets`, `panels` and
`togglePanel`, which matter only if you build one yourself.
