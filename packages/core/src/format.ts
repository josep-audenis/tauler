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
    style: z
      .enum(["number", "percent", "currency", "compact", "date"])
      .optional()
      .meta({ title: "Style", description: '"date" shows dates in the reader\'s locale.' }),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional()
      .meta({ title: "Currency", description: "ISO 4217 code, e.g. EUR." }),
    decimals: z.int().min(0).max(10).optional().meta({ title: "Decimals" }),
    compact: z
      .boolean()
      .optional()
      .meta({ title: "Shorten", description: "Large numbers as 1.2K, 3.4M; works with currency." }),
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
    labels: z
      .strictObject({
        empty: z.string().max(60).optional().meta({
          title: "Empty values",
          description: 'Default: "—" in table cells, "(Blank)" in charts and headers.',
        }),
        true: z
          .string()
          .max(60)
          .optional()
          .meta({ title: "True", description: 'Default: "true".' }),
        false: z
          .string()
          .max(60)
          .optional()
          .meta({ title: "False", description: 'Default: "false".' }),
      })
      .optional()
      .meta({
        title: "Value labels",
        description:
          "How empty and true/false values read in tables, matrices, charts and slicers.",
      }),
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
    description:
      "Colour per series name (or category for pie, funnel and sunburst charts and treemaps, place for sankey diagrams). Others use the palette.",
  });

/** Conditional formatting rule: first matching rule wins. */
export const ColorRuleSchema = z
  .strictObject({
    operator: z
      .enum(["gt", "gte", "lt", "lte", "eq", "contains"])
      .meta({ title: "When value is", description: "contains: case-insensitive text match." }),
    /** A number, or text for eq and contains. */
    value: z.union([z.number(), z.string().max(200)]).meta({ title: "Than" }),
    color: ColorSchema.meta({ title: "Colour", control: "color" }),
  })
  .meta({ title: "Rule" });

export type ColorRule = z.output<typeof ColorRuleSchema>;

/**
 * Gradient conditional formatting: colours interpolated between the lowest and highest value
 * (or fixed bounds). Power BI's "colour scale".
 */
export const ColorScaleSchema = z
  .strictObject({
    min: ColorSchema.meta({ title: "Lowest colour", control: "color" }),
    mid: ColorSchema.optional().meta({ title: "Middle colour", control: "color" }),
    max: ColorSchema.meta({ title: "Highest colour", control: "color" }),
    minValue: z
      .number()
      .optional()
      .meta({ title: "Lowest value", description: "Default: the column minimum." }),
    maxValue: z
      .number()
      .optional()
      .meta({ title: "Highest value", description: "Default: the column maximum." }),
  })
  .meta({ title: "Colour scale" });

export type ColorScale = z.output<typeof ColorScaleSchema>;

const hexToRgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const expandHex = (c: string) =>
  c.length === 4 ? `#${[...c.slice(1)].map((ch) => ch + ch).join("")}` : c.slice(0, 7);

/** Colour for `value` on `scale` given the column's range; undefined for non-numbers. */
export function scaleColor(
  value: unknown,
  scale: ColorScale,
  range: { min: number; max: number },
): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const lo = scale.minValue ?? range.min;
  const hi = scale.maxValue ?? range.max;
  let t = hi === lo ? 0.5 : (value - lo) / (hi - lo);
  t = Math.min(1, Math.max(0, t));
  const stops = [scale.min, ...(scale.mid ? [scale.mid] : []), scale.max].map((c) =>
    c === "transparent" ? [255, 255, 255] : hexToRgb(expandHex(c)),
  );
  const segment = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1)));
  const local = t * (stops.length - 1) - segment;
  const [a, b] = [stops[segment] ?? [0, 0, 0], stops[segment + 1] ?? [0, 0, 0]];
  const mix = a.map((v, i) => Math.round(v + ((b[i] ?? v) - v) * local));
  return `#${mix.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export function matchColorRule(
  value: unknown,
  rules: readonly ColorRule[] | undefined,
): string | undefined {
  if (value === null || value === undefined || !rules) return undefined;
  for (const rule of rules) {
    const v = rule.value;
    const hit =
      rule.operator === "contains"
        ? String(value).toLowerCase().includes(String(v).toLowerCase())
        : rule.operator === "eq"
          ? value === v
          : typeof value !== "number" || typeof v !== "number"
            ? false
            : rule.operator === "gt"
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
