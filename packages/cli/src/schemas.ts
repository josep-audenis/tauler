import {
  builtinWidgets,
  createDashboard,
  dashboardJsonSchema,
  describeCommands,
  describeWidget,
  themeJsonSchema,
} from "@tauler/core";

/** Discovery schemas for agents and editors (`tauler schema <name>`, MCP `tauler://schema/<name>`). */
export const SCHEMAS: Record<string, () => unknown> = {
  document: dashboardJsonSchema,
  commands: () => describeCommands(createDashboard({ title: "x" }).commands.values()),
  widgets: () => [...builtinWidgets.values()].map(describeWidget),
  theme: themeJsonSchema,
};
