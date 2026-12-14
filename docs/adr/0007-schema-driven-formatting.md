# ADR-0007: Power BI-style formatting as schema-driven document data

Status: Accepted (2026-12-14)

## Context

Users expect report-tool customizability: a format pane per visual (legend, axes, data labels,
colours, number formats), a report theme, conditional colours, switching visual type. Agents and
custom widgets must get the same surface, and documents must stay portable and safe.

## Decision

- Formatting is document data in three layers: `theme` (report), `widget.style` (General card,
  shared by every widget), `widget.options` (per visual type). Unset values inherit.
- Each widget's options are a Zod schema with `.meta({ title, description, control })`. The
  editor's format pane is generated from its JSON Schema export (`optionsJsonSchema`), with a
  few controls (`color`, `field`, `fields`, `textarea`) chosen by `control` metadata.
- Values are constrained to safe primitives: hex colours, enum choices, bounded numbers, a font
  pattern. Conditional formatting is declarative rules, not expressions.
- Renderers translate options to the chart library; documents never contain ECharts options.

## Consequences

- A custom widget gets a format pane and agent discoverability by declaring its options schema;
  no editor code per widget.
- Generated forms are less bespoke than hand-built panes; layout hints live in schema metadata.
- New formatting features are schema changes: after the first release they need migrations when
  they rename or restructure existing keys.
- Rejected: free-form CSS or raw chart options in documents (injection risk, non-portable).
