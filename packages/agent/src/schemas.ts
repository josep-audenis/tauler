import {
  builtinWidgets,
  createDashboard,
  dashboardJsonSchema,
  describeCommands,
  describeWidget,
  themeJsonSchema,
} from "@tauler/core";

/** JSON Schemas for agents and editors: the document, every command, widget types, the theme. */
export const SCHEMAS: Record<string, () => unknown> = {
  document: dashboardJsonSchema,
  commands: () => describeCommands(createDashboard({ title: "x" }).commands.values()),
  widgets: () => [...builtinWidgets.values()].map(describeWidget),
  theme: themeJsonSchema,
};
