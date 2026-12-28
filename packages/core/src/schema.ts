import { z } from "zod";
import { DATE_PRESETS, TIME_UNITS } from "./dates.js";
import { EXPRESSION_FUNCTIONS } from "./expression.js";
import { NumberFormatSchema, ThemeSchema, WidgetStyleSchema } from "./format.js";

/** Current dashboard document format version. Bump it together with a migration in migrate.ts. */
export const SCHEMA_VERSION = 1;

/** Identifier for sources, datasets and widgets: stable, URL- and JSON-Pointer-safe. */
export const IdSchema = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_-]{0,63}$/,
    "must start with a letter and contain only A-Z, a-z, 0-9, _ or - (max 64)",
  );

/** Identifier of a dashboard. It may start with a digit, so hosts can use a UUID. */
const DashboardIdSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/,
    "must start with a letter or digit and contain only A-Z, a-z, 0-9, _ or - (max 64)",
  );

export const MetadataSchema = z.strictObject({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
});

/**
 * A logical data source. Holds no credentials or URLs: `connectionRef` names a connection that
 * the host environment resolves (ADR-0004).
 */
export const SourceSchema = z.strictObject({
  adapter: z.string().min(1).max(100),
  connectionRef: z.string().min(1).max(200).optional(),
  title: z.string().max(200).optional(),
});

export const ComparisonOperatorSchema = z.enum([
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "in",
  "notNull",
  "isNull",
  /** Case-insensitive text match: the value, as text, includes the operand. */
  "contains",
  /** From the first to the second item of the value, both included; an unset one is no limit. */
  "between",
  /** Null or an empty text. */
  "isEmpty",
  "notEmpty",
]);
export const AggregateOperationSchema = z.enum([
  "sum",
  "avg",
  "min",
  "max",
  "count",
  /** Number of different non-empty values. */
  "countDistinct",
  "first",
  "last",
]);

const MeasuresSchema = z
  .array(
    z.strictObject({
      field: z.string().min(1).optional(),
      operation: AggregateOperationSchema,
      as: z.string().min(1),
    }),
  )
  .min(1);

/** Most ranges a `bin` transform makes. */
export const MAX_BINS = 1000;

/** Declarative, serializable, source-independent transforms applied to a dataset's result. */
export const TransformSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("select"), fields: z.array(z.string().min(1)).min(1) }),
  z.strictObject({
    type: z.literal("rename"),
    fields: z.record(z.string().min(1), z.string().min(1)),
  }),
  z
    .strictObject({
      type: z.literal("filter"),
      field: z.string().min(1),
      operator: ComparisonOperatorSchema,
      value: z.json().optional().describe("For in, a list; for between, [from, to]."),
    })
    .refine((t) => t.operator !== "between" || (Array.isArray(t.value) && t.value.length === 2), {
      message: "between takes [from, to]",
      path: ["value"],
    }),
  z.strictObject({
    type: z.literal("sort"),
    by: z
      .array(
        z.strictObject({ field: z.string().min(1), order: z.enum(["asc", "desc"]).optional() }),
      )
      .min(1),
  }),
  z.strictObject({ type: z.literal("limit"), count: z.int().min(0) }),
  /**
   * Keep the `count` rows with the highest `by` and merge the rest into one row, labelled
   * `other` in `field`, whose `by` is their sum. Use after an aggregate: one row per category.
   */
  z.strictObject({
    type: z.literal("top"),
    field: z.string().min(1),
    by: z.string().min(1),
    count: z.int().min(1).max(1000),
    other: z.string().max(200).optional(),
  }),
  z.strictObject({
    type: z.literal("calculate"),
    /** Name of the new (or replaced) field. */
    as: z.string().min(1).max(200),
    /** Safe expression over the row's fields, e.g. "if(orders > 0, revenue / orders, null)". */
    expression: z
      .string()
      .min(1)
      .max(2000)
      .describe(
        `Fields by name or [name with spaces]; numbers, 'strings', true/false/null; + - * / %, = != < <= > >=, and/or/not; functions: ${EXPRESSION_FUNCTIONS.join(", ")}.`,
      ),
  }),
  z.strictObject({
    type: z.literal("join"),
    /** The other dataset (any source): joins combine data across databases and files. */
    dataset: IdSchema,
    on: z
      .array(z.strictObject({ left: z.string().min(1), right: z.string().min(1) }))
      .min(1)
      .max(8),
    /** inner (default): matching rows only. left: keep every row of this dataset. */
    how: z.enum(["inner", "left"]).optional(),
    /** Fields to take from the other dataset; default all but the join keys. */
    fields: z.array(z.string().min(1)).max(200).optional(),
  }),
  z.strictObject({
    type: z.literal("aggregate"),
    groupBy: z.array(z.string().min(1)),
    measures: MeasuresSchema,
  }),
  /**
   * Group rows into equal ranges of a number: one row per range, lowest first and empty ranges
   * included, with its limits in `<field>_from` and `<field>_to`.
   */
  z.strictObject({
    type: z.literal("bin"),
    field: z.string().min(1),
    bins: z
      .int()
      .min(2)
      .max(MAX_BINS)
      .optional()
      .describe("At most this many ranges, with round limits. Default 10."),
    width: z
      .number()
      .positive()
      .optional()
      .describe("Exact width of each range, used instead of bins. Limits are its multiples."),
    measures: MeasuresSchema.optional().describe(
      'Computed per range. Default: the number of rows, as "count".',
    ),
  }),
]);

export const DatasetSchema = z.strictObject({
  source: IdSchema,
  /** Adapter-specific native query (SQL, pipeline, path…). Opaque to the core. */
  query: z.json().optional(),
  transforms: z.array(TransformSchema).optional(),
  /** What is known about the result's fields, by name. */
  fieldInfo: z
    .record(
      z.string().min(1),
      z.strictObject({
        label: z.string().min(1).max(100).optional(),
        group: z.string().max(100).optional(),
        hint: z.string().max(300).optional(),
        format: NumberFormatSchema.optional().describe(
          "How widgets write the field's values, unless they have a format of their own.",
        ),
        origin: z
          .string()
          .min(1)
          .max(300)
          .optional()
          .describe(
            'The source column the field comes from, e.g. "contracts.region". Fields of the same origin filter each other, whatever each dataset calls them.',
          ),
      }),
    )
    .optional(),
});

/** Visual-encoding semantics, independent of any chart library (Vega-Lite vocabulary). */
export const EncodingTypeSchema = z.enum(["nominal", "ordinal", "quantitative", "temporal"]);

export const EncodingChannelSchema = z.strictObject({
  field: z.string().min(1),
  type: EncodingTypeSchema.optional(),
  title: z.string().max(200).optional(),
  timeUnit: z
    .enum(TIME_UNITS)
    .optional()
    .describe("Group the field's dates into periods. For channels that hold categories or time."),
  aggregate: AggregateOperationSchema.optional().describe(
    "Combine the rows that share every category this way. For channels that hold a measure.",
  ),
});

/** Where a default date is relative to today: resolved each time the report is opened. */
export const RelativeDateSchema = z.strictObject({
  $period: z.enum(Object.keys(DATE_PRESETS) as [keyof typeof DATE_PRESETS]),
  bound: z.enum(["start", "end"]),
});

/**
 * A report-level value users pick at view time (slicers, chart clicks). Datasets use it with
 * `{ "$var": "<id>" }` in their query or filter transforms; the document only holds the definition
 * and an optional default. Unset (null, or [] when multiple) means "no filter".
 */
export const VariableSchema = z.strictObject({
  type: z.enum(["string", "number", "boolean", "date"]),
  /** Holds a list of values (multi-select slicers, `in` filters). */
  multiple: z.boolean().optional(),
  title: z.string().max(200).optional(),
  default: z
    .json()
    .optional()
    .describe(
      `A value of the variable's type. For a date it can be relative to today: {"$period": ${Object.keys(
        DATE_PRESETS,
      )
        .map((p) => `"${p}"`)
        .join(" | ")}, "bound": "start" | "end"}.`,
    ),
});

/** Report pages (tabs), in display order. Layout items name their page; none means the first. */
export const PageSchema = z.strictObject({
  id: IdSchema,
  title: z.string().min(1).max(200),
});

/** What happens when a user clicks a data point: set a variable to the clicked value of a channel. */
export const InteractionsSchema = z.strictObject({
  click: z
    .strictObject({
      /** Variable to set; clicking the selected value again clears it. */
      variable: IdSchema,
      channel: z
        .string()
        .min(1)
        .describe(
          "Encoding channel whose field value is taken (x, category, series…). For a table, a column name; for a matrix, rows.",
        ),
      endVariable: IdSchema.optional().describe(
        "Makes the click set a range: `variable` gets the start and this one the end. With a timeUnit on the channel, the first and last day of the period.",
      ),
    })
    .optional(),
});

export const WidgetSchema = z.strictObject({
  type: z.string().min(1).max(100),
  title: z.string().max(200).optional(),
  /** Short text under the title. */
  description: z.string().max(500).optional(),
  dataset: IdSchema.optional(),
  encoding: z.record(z.string().min(1), EncodingChannelSchema).optional(),
  /** Widget-type specific options, validated by the widget definition. */
  options: z.record(z.string(), z.json()).optional(),
  /** Container formatting shared by all widget types. */
  style: WidgetStyleSchema.optional(),
  interactions: InteractionsSchema.optional(),
});

/** Grid layout limits: keep documents sane without constraining real dashboards. */
export const MAX_GRID_COLUMNS = 48;

export const LayoutItemSchema = z.strictObject({
  widgetId: IdSchema,
  x: z.int().min(0),
  y: z.int().min(0),
  w: z.int().min(1),
  h: z.int().min(1),
  /** Page id; omitted means the first page (or the only one when there are no pages). */
  page: IdSchema.optional(),
});

export const LayoutSchema = z.strictObject({
  type: z.literal("grid"),
  columns: z.int().min(1).max(MAX_GRID_COLUMNS).default(12),
  /** Height of one grid row in CSS pixels. */
  rowHeight: z.int().min(8).max(400).default(80),
  items: z.array(LayoutItemSchema).default([]),
});

export const DashboardDocumentSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: DashboardIdSchema,
  metadata: MetadataSchema,
  sources: z.record(IdSchema, SourceSchema).default({}),
  datasets: z.record(IdSchema, DatasetSchema).default({}),
  widgets: z.record(IdSchema, WidgetSchema).default({}),
  layout: LayoutSchema.default({ type: "grid", columns: 12, rowHeight: 80, items: [] }),
  pages: z.array(PageSchema).max(100).optional(),
  variables: z.record(IdSchema, VariableSchema).optional(),
  theme: ThemeSchema.optional(),
});

export type Metadata = z.output<typeof MetadataSchema>;
export type Source = z.output<typeof SourceSchema>;
export type Transform = z.output<typeof TransformSchema>;
export type ComparisonOperator = z.output<typeof ComparisonOperatorSchema>;
export type AggregateOperation = z.output<typeof AggregateOperationSchema>;
export type Dataset = z.output<typeof DatasetSchema>;
export type EncodingType = z.output<typeof EncodingTypeSchema>;
export type RelativeDate = z.output<typeof RelativeDateSchema>;
export type EncodingChannel = z.output<typeof EncodingChannelSchema>;
export type Widget = z.output<typeof WidgetSchema>;
export type LayoutItem = z.output<typeof LayoutItemSchema>;
export type Variable = z.output<typeof VariableSchema>;
export type Page = z.output<typeof PageSchema>;
export type Interactions = z.output<typeof InteractionsSchema>;
export type Layout = z.output<typeof LayoutSchema>;
/** A parsed, defaults-filled dashboard document. */
export type DashboardDocument = z.output<typeof DashboardDocumentSchema>;
/** What a hand-written or stored document may look like before defaults are applied. */
export type DashboardDocumentInput = z.input<typeof DashboardDocumentSchema>;

/** JSON Schema (draft 2020-12) of the dashboard document, for editors, other languages and agents. */
export function dashboardJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(DashboardDocumentSchema, { io: "input" }) as Record<string, unknown>;
}
