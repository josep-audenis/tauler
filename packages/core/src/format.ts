import { z } from "zod";

/**
 * Formatting vocabulary shared by documents, widgets and the generated format pane.
 *
 * Metadata conventions (they flow into JSON Schema, so editors and agents read the same thing):
 * - `title` / `description`: labels and help text.
 * - `control`: rendering hint for editors: "color", "field" (a dataset field name), "fields",
 *   "textarea". Absent: derived from the JSON type.
 * Nested objects are sections of the format pane.
 */

/** Hex colours only (#rgb, #rrggbb, #rrggbbaa) or "transparent": no url(), no CSS injection. */
export const ColorSchema = z
  .string()
  .regex(
    /^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|transparent)$/,
    "must be a hex colour like #1f6feb, or transparent",
  );

export const color = (title: string, description?: string) =>
  ColorSchema.optional().meta({ title, control: "color", ...(description ? { description } : {}) });

const bool = (title: string, description?: string) =>
  z
    .boolean()
    .optional()
    .meta({ title, ...(description ? { description } : {}) });

export const NumberFormatSchema = z
  .strictObject({
    style: z.enum(["number", "percent", "currency", "compact"]).optional().meta({ title: "Style" }),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional()
      .meta({ title: "Currency", description: "ISO 4217 code, e.g. EUR." }),
    decimals: z.int().min(0).max(10).optional().meta({ title: "Decimals" }),
    prefix: z.string().max(20).optional().meta({ title: "Prefix" }),
    suffix: z.string().max(20).optional().meta({ title: "Suffix" }),
  })
  .meta({ title: "Number format" });

export type NumberFormat = z.output<typeof NumberFormatSchema>;

/** Container formatting every widget has (Power BI's "General" card). */
export const WidgetStyleSchema = z
  .strictObject({
    title: z
      .strictObject({
        show: bool("Show title"),
        color: color("Color"),
        fontSize: z.int().min(10).max(32).optional().meta({ title: "Font size" }),
        fontWeight: z.enum(["normal", "medium", "bold"]).optional().meta({ title: "Weight" }),
        align: z.enum(["left", "center", "right"]).optional().meta({ title: "Alignment" }),
      })
      .optional()
      .meta({ title: "Title" }),
    background: color("Background"),
    border: z
      .strictObject({
        show: bool("Show border"),
        color: color("Color"),
        width: z.int().min(0).max(8).optional().meta({ title: "Width" }),
        radius: z.int().min(0).max(32).optional().meta({ title: "Corner radius" }),
      })
      .optional()
      .meta({ title: "Border" }),
    padding: z.int().min(0).max(48).optional().meta({ title: "Padding" }),
    shadow: bool("Shadow"),
  })
  .meta({ title: "General" });

export type WidgetStyle = z.output<typeof WidgetStyleSchema>;

/** CSS font stack: names, spaces, commas, quotes and hyphens only. */
const FontFamilySchema = z
  .string()
  .max(200)
  .regex(/^[\w\s,"'-]+$/, "letters, spaces, commas, quotes and hyphens only");

/** Report-wide theme (Power BI's theme file). Every value has a built-in default. */
export const ThemeSchema = z
  .strictObject({
    mode: z.enum(["light", "dark", "system"]).meta({ title: "Mode" }),
    palette: z
      .array(ColorSchema.meta({ title: "Colour", control: "color" }))
      .min(1)
      .max(20)
      .optional()
      .meta({ title: "Data colours", description: "Series colours, in order." }),
    fontFamily: FontFamilySchema.optional().meta({ title: "Font family" }),
    fontSize: z.int().min(10).max(18).optional().meta({ title: "Base font size" }),
    background: color("Page background"),
    surface: color("Widget background"),
    text: color("Text colour"),
    mutedText: color("Secondary text colour"),
    border: color("Widget border colour"),
    radius: z.int().min(0).max(32).optional().meta({ title: "Widget corner radius" }),
    gap: z.int().min(0).max(48).optional().meta({ title: "Spacing between widgets" }),
  })
  .meta({ title: "Theme" });

export type Theme = z.output<typeof ThemeSchema>;

export const LegendSchema = z
  .strictObject({
    show: bool("Show legend", "Default: shown when there is more than one series."),
    position: z.enum(["top", "bottom", "left", "right"]).optional().meta({ title: "Position" }),
  })
  .meta({ title: "Legend" });

export const AxisSchema = (title: string) =>
  z
    .strictObject({
      show: bool("Show axis"),
      title: z.string().max(100).optional().meta({ title: "Axis title" }),
      labelRotate: z.int().min(-90).max(90).optional().meta({ title: "Label rotation" }),
      gridlines: bool("Gridlines"),
      min: z.number().optional().meta({ title: "Minimum", description: "Value axes only." }),
      max: z.number().optional().meta({ title: "Maximum", description: "Value axes only." }),
      format: NumberFormatSchema.optional(),
    })
    .meta({ title });

export const DataLabelsSchema = z
  .strictObject({
    show: bool("Show data labels"),
    format: NumberFormatSchema.optional(),
  })
  .meta({ title: "Data labels" });

export const SeriesColorsSchema = z
  .record(z.string(), ColorSchema.meta({ title: "Colour", control: "color" }))
  .meta({
    title: "Series colours",
    description: "Colour per series name (or category for pie charts). Others use the palette.",
  });

/** Conditional formatting rule: first matching rule wins. */
export const ColorRuleSchema = z
  .strictObject({
    operator: z.enum(["gt", "gte", "lt", "lte", "eq"]).meta({ title: "When value is" }),
    value: z.number().meta({ title: "Than" }),
    color: ColorSchema.meta({ title: "Colour", control: "color" }),
  })
  .meta({ title: "Rule" });

export type ColorRule = z.output<typeof ColorRuleSchema>;

export function matchColorRule(
  value: unknown,
  rules: readonly ColorRule[] | undefined,
): string | undefined {
  if (typeof value !== "number" || !rules) return undefined;
  for (const rule of rules) {
    const v = rule.value;
    const hit =
      rule.operator === "gt"
        ? value > v
        : rule.operator === "gte"
          ? value >= v
          : rule.operator === "lt"
            ? value < v
            : rule.operator === "lte"
              ? value <= v
              : value === v;
    if (hit) return rule.color;
  }
  return undefined;
}

/** JSON Schema of the report theme, for theme editors. */
export function themeJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(ThemeSchema, { io: "input" }) as Record<string, unknown>;
}
