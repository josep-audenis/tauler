# ADR-0005: Headless widget metadata, swappable renderers

Status: Accepted (2026-12-14)

## Decision

- `WidgetDefinition` (in core, no UI): channels, options schema, default size, description.
  Validation, agents (`describeWidget`) and the future inspector all read it.
- Renderers are React components registered by type in `@tauler/react`.
- Apache ECharts (Apache-2.0, maintained, tree-shakable via `echarts/core`) renders charts through a
  pure function `cartesianOption(widget, frame)`; the document never contains ECharts options.
  SVG renderer: crisp at any zoom, works in jsdom tests, friendlier to server rendering.
- The viewer uses CSS grid for layout. Drag/resize is an editor concern: a pointer layer in
  `@tauler/react/editor` over the same grid (no react-grid-layout dependency).

## Consequences

- Swapping the chart library touches one module per chart type.
- Renderer-specific escape hatches (raw ECharts options) are not provided yet; add one explicitly
  marked non-portable when a real need appears.

## Rejected

- react-grid-layout in the viewer: a read-only grid needs no drag code. It remains a candidate for
  the editor.
- Storing ECharts options in documents: ties the format to one library and is hard for agents to
  validate.
