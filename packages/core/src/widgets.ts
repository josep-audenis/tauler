import { z } from "zod";
import {
  AxisSchema,
  ColorRuleSchema,
  ColorScaleSchema,
  color,
  DataLabelsSchema,
  LegendSchema,
  NumberFormatSchema,
  SeriesColorsSchema,
  WidgetStyleSchema,
} from "./format.js";
import { fromZodError, issue, pointer, type TaulerIssue } from "./issues.js";
import {
  AggregateOperationSchema,
  type EncodingChannel,
  type EncodingType,
  MAX_BINS,
  type Widget,
} from "./schema.js";

export interface ChannelDefinition {
  /** Field-well label in editors, e.g. "X-axis". */
  label: string;
  required: boolean;
  description: string;
  /** Encoding types that make sense for the channel. Omitted: any. */
  accepts?: EncodingType[];
  /** Dates can be grouped into periods (the binding's `timeUnit`). */
  timeUnit?: boolean;
  /**
   * Rows that share every category are combined, and the binding's `aggregate` says how (default:
   * sum). Not for widget types with one aggregation for all their measures, in their options.
   */
  aggregate?: boolean;
}

/**
 * Headless description of a widget type: what it needs and how it is configured. Rendering lives
 * elsewhere (e.g. @tauler/react) so the same metadata serves the editor, CLI, MCP and validation.
 */
export interface WidgetDefinition {
  type: string;
  displayName: string;
  description: string;
  requiresDataset: boolean;
  channels: Record<string, ChannelDefinition>;
  options: z.ZodType<Record<string, unknown>>;
  defaultSize: { w: number; h: number };
  /** Clicking a data point can set a report variable (`interactions.click`). */
  clickable?: boolean;
}

export type WidgetRegistry = ReadonlyMap<string, WidgetDefinition>;

export function createWidgetRegistry(definitions: Iterable<WidgetDefinition>): WidgetRegistry {
  const registry = new Map<string, WidgetDefinition>();
  for (const def of definitions) {
    if (registry.has(def.type)) throw new Error(`Duplicate widget type "${def.type}"`);
    registry.set(def.type, def);
  }
  return registry;
}

const numberFormat = NumberFormatSchema.optional();

const xyChannels: Record<string, ChannelDefinition> = {
  x: {
    label: "X-axis",
    required: true,
    description: "Category or time axis field.",
    accepts: ["nominal", "ordinal", "temporal", "quantitative"],
    timeUnit: true,
  },
  y: {
    label: "Y-axis",
    required: true,
    description: "Measured value field.",
    accepts: ["quantitative"],
    aggregate: true,
  },
  series: {
    label: "Legend",
    required: false,
    description: "Field that splits data into one series per distinct value.",
    accepts: ["nominal", "ordinal"],
    timeUnit: true,
  },
};

/** Formatting shared by line, bar and scatter charts. */
const cartesianFormat = {
  legend: LegendSchema.optional(),
  xAxis: AxisSchema("X-axis").optional(),
  yAxis: AxisSchema("Y-axis").optional(),
  dataLabels: DataLabelsSchema.optional(),
  seriesColors: SeriesColorsSchema.optional(),
  tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
};

export const lineChartWidget: WidgetDefinition = {
  type: "line-chart",
  displayName: "Line chart",
  description: "Trend of a measure over an ordered dimension, usually time.",
  requiresDataset: true,
  channels: xyChannels,
  options: z.strictObject({
    line: z
      .strictObject({
        smooth: z.boolean().optional().meta({ title: "Smooth" }),
        width: z.int().min(1).max(8).optional().meta({ title: "Stroke width" }),
        area: z.boolean().optional().meta({ title: "Fill area" }),
        markers: z.enum(["auto", "always", "never"]).optional().meta({ title: "Markers" }),
        stacked: z.boolean().optional().meta({ title: "Stack series" }),
      })
      .optional()
      .meta({ title: "Lines" }),
    ...cartesianFormat,
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

export const areaChartWidget: WidgetDefinition = {
  type: "area-chart",
  displayName: "Area chart",
  description: "Trend with the area under each line filled; stack series to show a total.",
  requiresDataset: true,
  channels: xyChannels,
  options: z.strictObject({
    line: z
      .strictObject({
        smooth: z.boolean().optional().meta({ title: "Smooth" }),
        width: z.int().min(1).max(8).optional().meta({ title: "Stroke width" }),
        opacity: z.number().min(0.05).max(1).optional().meta({ title: "Fill opacity" }),
        markers: z.enum(["auto", "always", "never"]).optional().meta({ title: "Markers" }),
        stacked: z.boolean().optional().meta({ title: "Stack series" }),
      })
      .optional()
      .meta({ title: "Areas" }),
    ...cartesianFormat,
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

export const barChartWidget: WidgetDefinition = {
  type: "bar-chart",
  displayName: "Bar chart",
  description: "Compare a measure across categories.",
  requiresDataset: true,
  channels: xyChannels,
  options: z.strictObject({
    bars: z
      .strictObject({
        horizontal: z.boolean().optional().meta({ title: "Horizontal" }),
        stacked: z.boolean().optional().meta({ title: "Stack series" }),
        radius: z.int().min(0).max(16).optional().meta({ title: "Corner radius" }),
        maxWidth: z.int().min(4).max(200).optional().meta({ title: "Max bar width" }),
      })
      .optional()
      .meta({ title: "Bars" }),
    ...cartesianFormat,
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

export const histogramWidget: WidgetDefinition = {
  type: "histogram",
  displayName: "Histogram",
  description:
    "How the values of a number are distributed: rows grouped into equal ranges, one bar per range.",
  requiresDataset: true,
  channels: {
    value: {
      label: "Values",
      required: true,
      description: "Number to group into ranges, one value per row.",
      accepts: ["quantitative"],
    },
    measure: {
      label: "Measure",
      required: false,
      description: "Field aggregated per range. Without it, bars count the rows.",
    },
  },
  options: z.strictObject({
    bins: z
      .int()
      .min(2)
      .max(MAX_BINS)
      .optional()
      .meta({ title: "Ranges", description: "At most this many, with round limits. Default 10." }),
    width: z.number().positive().optional().meta({
      title: "Range width",
      description: "Exact width of each range, used instead of their number.",
    }),
    aggregate: AggregateOperationSchema.optional().meta({
      title: "Aggregation",
      description: "Of the measure, when there is one. Defaults to sum.",
    }),
    color: color("Bar colour"),
    xAxis: AxisSchema("X-axis").optional(),
    yAxis: AxisSchema("Y-axis").optional(),
    dataLabels: DataLabelsSchema.optional(),
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 6, h: 4 },
};

export const boxPlotWidget: WidgetDefinition = {
  type: "box-plot",
  displayName: "Box plot",
  description:
    "How the values of a number spread in each category: median, quartiles, whiskers and outliers, worked out from the rows.",
  requiresDataset: true,
  channels: {
    category: {
      label: "Categories",
      required: true,
      description: "One box per distinct value, in the order of the data.",
      accepts: ["nominal", "ordinal", "temporal", "quantitative"],
      timeUnit: true,
    },
    value: {
      label: "Values",
      required: true,
      description: "Number whose spread is shown, one value per row: not totals or averages.",
      accepts: ["quantitative"],
    },
  },
  options: z.strictObject({
    color: color("Box colour"),
    xAxis: AxisSchema("X-axis").optional(),
    yAxis: AxisSchema("Y-axis").optional(),
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

export const comboChartWidget: WidgetDefinition = {
  type: "combo-chart",
  displayName: "Line and column chart",
  description: "Columns for one measure and a line for another over the same categories.",
  requiresDataset: true,
  channels: {
    x: xyChannels.x as ChannelDefinition,
    y: {
      label: "Column values",
      required: true,
      description: "Measure drawn as columns, summed per category.",
      accepts: ["quantitative"],
      aggregate: true,
    },
    y2: {
      label: "Line values",
      required: true,
      description: "Measure drawn as a line, summed per category.",
      accepts: ["quantitative"],
      aggregate: true,
    },
  },
  options: z.strictObject({
    combo: z
      .strictObject({
        secondaryAxis: z
          .boolean()
          .optional()
          .meta({ title: "Line on its own axis", description: "Default on." }),
        smooth: z.boolean().optional().meta({ title: "Smooth line" }),
        radius: z.int().min(0).max(16).optional().meta({ title: "Column corner radius" }),
      })
      .optional()
      .meta({ title: "Columns and line" }),
    ...cartesianFormat,
    y2Axis: AxisSchema("Line axis").optional(),
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

const pointsFormat = z
  .strictObject({
    size: z.int().min(2).max(40).optional().meta({ title: "Point size" }),
    opacity: z.number().min(0.1).max(1).optional().meta({ title: "Opacity" }),
  })
  .optional()
  .meta({ title: "Points" });

export const scatterChartWidget: WidgetDefinition = {
  type: "scatter-chart",
  displayName: "Scatter chart",
  description: "Relationship between two measures, one point per row.",
  requiresDataset: true,
  channels: {
    x: {
      label: "X-axis",
      required: true,
      description: "First measure.",
      accepts: ["quantitative", "temporal"],
    },
    y: {
      label: "Y-axis",
      required: true,
      description: "Second measure.",
      accepts: ["quantitative"],
    },
    series: xyChannels.series as ChannelDefinition,
    size: {
      label: "Size",
      required: false,
      description: "Measure mapped to point size.",
      accepts: ["quantitative"],
    },
  },
  options: z.strictObject({
    points: pointsFormat,
    ...cartesianFormat,
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

export const pieChartWidget: WidgetDefinition = {
  type: "pie-chart",
  displayName: "Pie / doughnut",
  description: "Share of a total across a few categories.",
  requiresDataset: true,
  channels: {
    category: {
      label: "Legend",
      required: true,
      description: "Slices: one per distinct value.",
      accepts: ["nominal", "ordinal"],
      timeUnit: true,
    },
    value: {
      label: "Values",
      required: true,
      description: "Measure summed per slice.",
      accepts: ["quantitative"],
      aggregate: true,
    },
  },
  options: z.strictObject({
    slices: z
      .strictObject({
        donut: z.boolean().optional().meta({ title: "Doughnut" }),
        innerRadius: z.int().min(10).max(90).optional().meta({ title: "Hole size (%)" }),
        sort: z.enum(["none", "asc", "desc"]).optional().meta({ title: "Sort slices" }),
      })
      .optional()
      .meta({ title: "Slices" }),
    labels: z
      .strictObject({
        show: z.boolean().optional().meta({ title: "Show labels" }),
        content: z
          .enum(["category", "value", "percent", "category-percent"])
          .optional()
          .meta({ title: "Content" }),
        position: z.enum(["outside", "inside"]).optional().meta({ title: "Position" }),
      })
      .optional()
      .meta({ title: "Detail labels" }),
    legend: LegendSchema.optional(),
    seriesColors: SeriesColorsSchema.optional(),
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 4, h: 4 },
  clickable: true,
};

export const funnelChartWidget: WidgetDefinition = {
  type: "funnel-chart",
  displayName: "Funnel chart",
  description:
    "Stages of a process in the order of the data, with the percentage kept from each stage to the next.",
  requiresDataset: true,
  channels: {
    category: {
      label: "Stages",
      required: true,
      description: "One step per distinct value, in the order the data lists them.",
      accepts: ["nominal", "ordinal"],
      timeUnit: true,
    },
    value: {
      label: "Values",
      required: true,
      description: "Measure summed per stage.",
      accepts: ["quantitative"],
      aggregate: true,
    },
  },
  options: z.strictObject({
    labels: z
      .strictObject({
        show: z.boolean().optional().meta({ title: "Show labels" }),
        content: z.enum(["category", "value", "percent", "all"]).optional().meta({
          title: "Content",
          description: "Percent: what is kept of the previous stage. Default: all.",
        }),
      })
      .optional()
      .meta({ title: "Detail labels" }),
    format: numberFormat,
    seriesColors: SeriesColorsSchema.optional(),
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 4, h: 4 },
  clickable: true,
};

export const waterfallChartWidget: WidgetDefinition = {
  type: "waterfall-chart",
  displayName: "Waterfall chart",
  description:
    "How rises and falls, in the order of the data, add up to a total: each bar starts where the last one ended.",
  requiresDataset: true,
  channels: {
    category: {
      label: "Steps",
      required: true,
      description: "One bar per distinct value, in the order the data lists them.",
      accepts: ["nominal", "ordinal", "temporal", "quantitative"],
      timeUnit: true,
    },
    value: {
      label: "Change",
      required: true,
      description: "Change summed per step: above zero it rises, below zero it falls.",
      accepts: ["quantitative"],
      aggregate: true,
    },
  },
  options: z.strictObject({
    total: z
      .strictObject({
        show: z.boolean().optional().meta({ title: "Show total", description: "Default on." }),
        label: z
          .string()
          .max(100)
          .optional()
          .meta({ title: "Label", description: "Default: Total." }),
      })
      .optional()
      .meta({ title: "Total" }),
    bars: z
      .strictObject({
        riseColor: color("Rise colour", "Rises are hollow."),
        fallColor: color("Fall colour", "Falls are filled."),
        totalColor: color("Total colour", "The total is striped."),
      })
      .optional()
      .meta({ title: "Bars" }),
    legend: z
      .strictObject({ show: z.boolean().optional().meta({ title: "Show legend" }) })
      .optional()
      .meta({ title: "Legend" }),
    xAxis: AxisSchema("X-axis").optional(),
    yAxis: AxisSchema("Y-axis").optional(),
    dataLabels: DataLabelsSchema.optional(),
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

/** Levels that split a total, outermost first, for the visuals that draw parts within parts. */
const levelChannels: Record<string, ChannelDefinition> = {
  category: {
    label: "Categories",
    required: true,
    description: "First level: one part per distinct value.",
    accepts: ["nominal", "ordinal"],
    timeUnit: true,
  },
  detail: {
    label: "Details",
    required: false,
    description: "Second level: splits each category into its own values.",
    accepts: ["nominal", "ordinal"],
    timeUnit: true,
  },
  detail2: {
    label: "Third level",
    required: false,
    description: "Splits each part of the level above into its own values.",
    accepts: ["nominal", "ordinal"],
    timeUnit: true,
  },
  detail3: {
    label: "Fourth level",
    required: false,
    description: "Splits each part of the level above into its own values.",
    accepts: ["nominal", "ordinal"],
    timeUnit: true,
  },
  value: {
    label: "Values",
    required: true,
    description: "Measure summed per part. Only totals above zero have an area.",
    accepts: ["quantitative"],
    aggregate: true,
  },
};

/** Formatting shared by the visuals that name their parts. */
const partsFormat = (content: "all" | "category") => ({
  labels: z
    .strictObject({
      show: z.boolean().optional().meta({ title: "Show labels" }),
      content: z
        .enum(["category", "value", "all"])
        .optional()
        .meta({ title: "Content", description: `Default: ${content}.` }),
    })
    .optional()
    .meta({ title: "Detail labels" }),
  format: numberFormat,
  seriesColors: SeriesColorsSchema.optional(),
  tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
});

export const treemapWidget: WidgetDefinition = {
  type: "treemap",
  displayName: "Treemap",
  description:
    "Parts of a total as rectangles sized by a measure, split by one to four levels of categories.",
  requiresDataset: true,
  channels: levelChannels,
  options: z.strictObject(partsFormat("all")),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

export const sunburstWidget: WidgetDefinition = {
  type: "sunburst",
  displayName: "Sunburst",
  description:
    "Parts of a total as rings, one per level of categories: each part is split by the ring around it. Suits levels of uneven depth.",
  requiresDataset: true,
  channels: levelChannels,
  options: z.strictObject(partsFormat("category")),
  defaultSize: { w: 5, h: 5 },
  clickable: true,
};

export const sankeyWidget: WidgetDefinition = {
  type: "sankey",
  displayName: "Sankey diagram",
  description:
    "How an amount flows from one place to another, as bands as wide as the amount. A name in both fields is one place, so flows can go through several steps, but not in a circle.",
  requiresDataset: true,
  channels: {
    from: {
      label: "From",
      required: true,
      description: "Where each flow starts.",
      accepts: ["nominal", "ordinal"],
    },
    to: {
      label: "To",
      required: true,
      description: "Where each flow ends.",
      accepts: ["nominal", "ordinal"],
    },
    value: {
      label: "Amount",
      required: true,
      description: "Measure summed per flow. Only totals above zero have a width.",
      accepts: ["quantitative"],
      aggregate: true,
    },
  },
  options: z.strictObject(partsFormat("category")),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

/** Formatting shared by the visuals that colour a measure. */
const colorScaleFormat = {
  colorScale: ColorScaleSchema.optional().meta({
    title: "Colour scale",
    description: "Default: a light to full shade of the first data colour.",
  }),
  format: numberFormat,
  legend: LegendSchema.extend({
    show: z.boolean().optional().meta({ title: "Show colour legend" }),
  })
    .optional()
    .meta({ title: "Legend" }),
};

export const heatmapWidget: WidgetDefinition = {
  type: "heatmap",
  displayName: "Heatmap",
  description: "A grid of two categories whose cells are coloured by an aggregated measure.",
  requiresDataset: true,
  channels: {
    rows: {
      label: "Rows",
      required: true,
      description: "One row per distinct value, in the order of the data.",
      accepts: ["nominal", "ordinal", "temporal", "quantitative"],
      timeUnit: true,
    },
    columns: {
      label: "Columns",
      required: true,
      description: "One column per distinct value, in the order of the data.",
      accepts: ["nominal", "ordinal", "temporal", "quantitative"],
      timeUnit: true,
    },
    values: {
      label: "Values",
      required: true,
      description: "Measure aggregated in each cell.",
      accepts: ["quantitative"],
    },
  },
  options: z.strictObject({
    aggregate: AggregateOperationSchema.optional().meta({
      title: "Aggregation",
      description: "Defaults to sum.",
    }),
    ...colorScaleFormat,
    xAxis: AxisSchema("X-axis").optional(),
    yAxis: AxisSchema("Y-axis").optional(),
    dataLabels: DataLabelsSchema.optional(),
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

/** The measures of a radar chart, one axis each. A shape needs at least three. */
const radarMeasures = Object.fromEntries(
  ["value", "value2", "value3", "value4", "value5", "value6", "value7", "value8"].map(
    (channel, i): [string, ChannelDefinition] => [
      channel,
      {
        label: `Measure ${i + 1}`,
        required: i < 3,
        description: "Measure aggregated per series, drawn on its own axis.",
        accepts: ["quantitative"],
      },
    ],
  ),
);

export const radarChartWidget: WidgetDefinition = {
  type: "radar-chart",
  displayName: "Radar chart",
  description: "Compare series across three to eight measures, one closed shape per series.",
  requiresDataset: true,
  channels: {
    series: {
      label: "Legend",
      required: false,
      description: "Field that draws one shape per distinct value. Without it, a single shape.",
      accepts: ["nominal", "ordinal"],
    },
    ...radarMeasures,
  },
  options: z.strictObject({
    aggregate: AggregateOperationSchema.optional().meta({
      title: "Aggregation",
      description: "Defaults to sum.",
    }),
    max: z.number().positive().optional().meta({
      title: "Maximum",
      description:
        "One maximum for every axis, for measures on the same scale; a higher value extends it. Default: a round number at or above the highest value of each measure.",
    }),
    fill: z.boolean().optional().meta({ title: "Fill shapes", description: "Default on." }),
    format: numberFormat,
    legend: LegendSchema.optional(),
    seriesColors: SeriesColorsSchema.optional(),
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 5, h: 4 },
  clickable: true,
};

const mapName = z.string().min(1).max(100).optional().meta({
  title: "Map",
  description: 'Name of a map the app provides. Default: "world", its countries.',
});

export const regionMapWidget: WidgetDefinition = {
  type: "region-map",
  displayName: "Region map",
  description:
    "Countries of the world, or the regions of another map the app provides, coloured by an aggregated measure.",
  requiresDataset: true,
  channels: {
    location: {
      label: "Location",
      required: true,
      description:
        "Country as an ISO 3166 code (ES, ESP) or an English name; for other maps, a region's name.",
      accepts: ["nominal", "ordinal"],
    },
    value: {
      label: "Values",
      required: true,
      description: "Measure aggregated per region.",
      accepts: ["quantitative"],
    },
  },
  options: z.strictObject({
    map: mapName,
    aggregate: AggregateOperationSchema.optional().meta({
      title: "Aggregation",
      description: "Combines the rows of one region. Defaults to sum.",
    }),
    ...colorScaleFormat,
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 6, h: 5 },
  clickable: true,
};

export const pinMapWidget: WidgetDefinition = {
  type: "pin-map",
  displayName: "Pin map",
  description: "Places on a map by latitude and longitude, one pin per row.",
  requiresDataset: true,
  channels: {
    latitude: {
      label: "Latitude",
      required: true,
      description: "Decimal degrees, from -90 to 90.",
      accepts: ["quantitative"],
    },
    longitude: {
      label: "Longitude",
      required: true,
      description: "Decimal degrees, from -180 to 180.",
      accepts: ["quantitative"],
    },
    label: {
      label: "Label",
      required: false,
      description: "Name of each place.",
      accepts: ["nominal", "ordinal"],
    },
    series: {
      label: "Legend",
      required: false,
      description: "Field that gives pins one colour per distinct value.",
      accepts: ["nominal", "ordinal"],
    },
    size: {
      label: "Size",
      required: false,
      description: "Measure mapped to the area of each pin.",
      accepts: ["quantitative"],
    },
  },
  options: z.strictObject({
    map: mapName,
    points: pointsFormat,
    labels: z
      .strictObject({
        show: z.boolean().optional().meta({
          title: "Show labels",
          description: "Default off. Labels that would overlap are left out.",
        }),
      })
      .optional()
      .meta({ title: "Detail labels" }),
    format: numberFormat,
    legend: LegendSchema.optional(),
    seriesColors: SeriesColorsSchema.optional(),
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 6, h: 5 },
  clickable: true,
};

export const timelineWidget: WidgetDefinition = {
  type: "timeline",
  displayName: "Timeline",
  description:
    "One bar per row from a start date to an end date (Gantt), to see what runs when and what ends soon.",
  requiresDataset: true,
  channels: {
    label: {
      label: "Items",
      required: true,
      description: "Names each bar. Every row gets its own bar, in the order of the data.",
      accepts: ["nominal", "ordinal", "quantitative"],
    },
    start: {
      label: "Start date",
      required: true,
      description: "When the item starts.",
      accepts: ["temporal"],
    },
    end: {
      label: "End date",
      required: true,
      description: "When the item ends; a date without a time is included. Empty: no end date.",
      accepts: ["temporal"],
    },
    series: {
      label: "Legend",
      required: false,
      description: "Field that gives bars one colour per distinct value.",
      accepts: ["nominal", "ordinal"],
    },
  },
  options: z.strictObject({
    today: z
      .boolean()
      .optional()
      .meta({ title: "Today line", description: "Default on; the dates shown then reach today." }),
    legend: LegendSchema.optional(),
    seriesColors: SeriesColorsSchema.optional(),
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 6, h: 5 },
  clickable: true,
};

const priceChannel = (label: string): ChannelDefinition => ({
  label,
  required: true,
  description: `${label} of the period.`,
  accepts: ["quantitative"],
});

export const candlestickChartWidget: WidgetDefinition = {
  type: "candlestick-chart",
  displayName: "Candlestick chart",
  description: "Opening, highest, lowest and closing price per period, one candle per row.",
  requiresDataset: true,
  channels: {
    date: {
      label: "Date",
      required: true,
      description:
        "Period of each candle. Candles are put in order; periods without one take no room.",
      accepts: ["temporal"],
    },
    open: priceChannel("Opening price"),
    high: priceChannel("Highest price"),
    low: priceChannel("Lowest price"),
    close: priceChannel("Closing price"),
  },
  options: z.strictObject({
    candles: z
      .strictObject({
        riseColor: color("Rise colour", "Rising candles are hollow."),
        fallColor: color("Fall colour", "Falling candles are filled."),
      })
      .optional()
      .meta({ title: "Candles" }),
    legend: z
      .strictObject({ show: z.boolean().optional().meta({ title: "Show legend" }) })
      .optional()
      .meta({ title: "Legend" }),
    xAxis: AxisSchema("X-axis").optional(),
    yAxis: AxisSchema("Y-axis").optional(),
    tooltip: z.boolean().optional().meta({ title: "Tooltips" }),
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

export const kpiWidget: WidgetDefinition = {
  type: "kpi",
  displayName: "KPI card",
  description: "A single headline number aggregated from one field.",
  requiresDataset: true,
  channels: {
    value: {
      label: "Value",
      required: true,
      description: "Field to aggregate.",
      accepts: ["quantitative"],
    },
    date: {
      label: "Date",
      required: false,
      description: "Date field for comparing with the previous period.",
      accepts: ["temporal"],
    },
  },
  options: z.strictObject({
    aggregate: AggregateOperationSchema.optional().meta({
      title: "Aggregation",
      description: "Defaults to sum.",
    }),
    comparison: z
      .strictObject({
        period: z.enum(["month", "quarter", "year"]).optional().meta({
          title: "Period",
          description:
            "With a Date field: show this period so far and compare it with the same span of the previous one.",
        }),
        target: z.number().optional().meta({ title: "Target" }),
        higherIsBetter: z
          .boolean()
          .optional()
          .meta({ title: "Higher is better", description: "Colours the change. Default on." }),
      })
      .optional()
      .meta({ title: "Comparison" }),
    value: z
      .strictObject({
        format: numberFormat,
        color: color("Colour"),
        fontSize: z.int().min(12).max(96).optional().meta({ title: "Font size" }),
        align: z.enum(["left", "center", "right"]).optional().meta({ title: "Alignment" }),
      })
      .optional()
      .meta({ title: "Callout value" }),
    label: z
      .strictObject({
        show: z.boolean().optional().meta({ title: "Show label" }),
        text: z
          .string()
          .max(200)
          .optional()
          .meta({ title: "Text", description: "Default: the aggregation and field." }),
        color: color("Colour"),
      })
      .optional()
      .meta({ title: "Category label" }),
    conditionalColors: z.array(ColorRuleSchema).max(10).optional().meta({
      title: "Conditional colours",
      description: "First matching rule colours the value.",
    }),
  }),
  defaultSize: { w: 3, h: 2 },
};

export const tableWidget: WidgetDefinition = {
  type: "table",
  displayName: "Table",
  description: "Tabular view of a dataset.",
  requiresDataset: true,
  channels: {},
  options: z.strictObject({
    columns: z.array(z.string().min(1)).optional().meta({
      title: "Columns",
      description: "Fields to show, in order. Default: all.",
      control: "fields",
    }),
    maxRows: z.int().min(1).max(10_000).optional().meta({ title: "Max rows" }),
    pageSize: z
      .int()
      .min(1)
      .max(1000)
      .optional()
      .meta({ title: "Rows per page", description: "Default: every row in one scrolling list." }),
    grid: z
      .strictObject({
        density: z.enum(["compact", "normal", "comfortable"]).optional().meta({ title: "Density" }),
        striped: z.boolean().optional().meta({ title: "Striped rows" }),
        gridlines: z.boolean().optional().meta({ title: "Row lines" }),
        fontSize: z.int().min(9).max(20).optional().meta({ title: "Font size" }),
      })
      .optional()
      .meta({ title: "Grid" }),
    header: z
      .strictObject({
        background: color("Background"),
        color: color("Text colour"),
        bold: z.boolean().optional().meta({ title: "Bold" }),
      })
      .optional()
      .meta({ title: "Column headers" }),
    numberFormat: numberFormat,
    columnFormats: z.record(z.string(), NumberFormatSchema).optional().meta({
      title: "Column formats",
      description: "Per column name, e.g. currency, percent or date. Overrides the number format.",
    }),
    conditionalColors: z.record(z.string(), z.array(ColorRuleSchema).max(10)).optional().meta({
      title: "Conditional colours",
      description: "Rules per column name; first match colours the cell text.",
    }),
    colorScales: z.record(z.string(), ColorScaleSchema).optional().meta({
      title: "Colour scales",
      description: "Per column name: cell background shaded from lowest to highest value.",
    }),
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

export const matrixWidget: WidgetDefinition = {
  type: "matrix",
  displayName: "Matrix",
  description: "Pivot table: a measure aggregated by row values and, optionally, column values.",
  requiresDataset: true,
  channels: {
    rows: {
      label: "Rows",
      required: true,
      description: "One row per distinct value.",
      accepts: ["nominal", "ordinal", "temporal", "quantitative"],
      timeUnit: true,
    },
    columns: {
      label: "Columns",
      required: false,
      description: "One column per distinct value. Without it, a single value column.",
      accepts: ["nominal", "ordinal", "temporal", "quantitative"],
      timeUnit: true,
    },
    values: {
      label: "Values",
      required: true,
      description: "Measure aggregated in each cell.",
      accepts: ["quantitative"],
    },
  },
  options: z.strictObject({
    aggregate: AggregateOperationSchema.optional().meta({
      title: "Aggregation",
      description: "Defaults to sum.",
    }),
    format: numberFormat,
    totals: z
      .boolean()
      .optional()
      .meta({ title: "Totals", description: "Row and column totals. Default on." }),
    maxRows: z.int().min(1).max(10_000).optional().meta({ title: "Max rows" }),
    colorScale: ColorScaleSchema.optional().meta({
      title: "Colour scale",
      description: "Cell background shaded from lowest to highest value.",
    }),
  }),
  defaultSize: { w: 6, h: 4 },
  clickable: true,
};

export const gaugeWidget: WidgetDefinition = {
  type: "gauge",
  displayName: "Gauge",
  description:
    "One aggregated value on a dial between a minimum and a maximum, with an optional target.",
  requiresDataset: true,
  channels: {
    value: {
      label: "Value",
      required: true,
      description: "Field to aggregate.",
      accepts: ["quantitative"],
    },
  },
  options: z.strictObject({
    aggregate: AggregateOperationSchema.optional().meta({
      title: "Aggregation",
      description: "Defaults to sum.",
    }),
    min: z.number().optional().meta({ title: "Minimum", description: "Default 0." }),
    max: z
      .number()
      .optional()
      .meta({ title: "Maximum", description: "Default: a round number above the value." }),
    target: z.number().optional().meta({ title: "Target" }),
    format: numberFormat,
    color: color("Bar colour"),
    conditionalColors: z.array(ColorRuleSchema).max(10).optional().meta({
      title: "Conditional colours",
      description: "First matching rule colours the bar.",
    }),
  }),
  defaultSize: { w: 3, h: 3 },
};

export const slicerWidget: WidgetDefinition = {
  type: "slicer",
  displayName: "Slicer",
  description:
    "Lets viewers pick values for a report variable; every dataset using the variable is filtered.",
  requiresDataset: false,
  channels: {
    field: {
      label: "Values",
      required: false,
      description:
        "Field whose distinct values are offered. Without it, the slicer offers free input.",
    },
  },
  options: z.strictObject({
    variable: z.string().optional().meta({
      title: "Variable",
      description: "The report variable this slicer sets.",
      control: "variable",
    }),
    style: z.enum(["list", "dropdown", "buttons", "date-range", "number-range"]).optional().meta({
      title: "Style",
      description:
        'Default: list. "date-range" and "number-range" offer two inputs: the variable gets the start (or minimum), "End variable" the end (or maximum).',
    }),
    endVariable: z.string().optional().meta({
      title: "End variable",
      description: "For ranges: the report variable that gets the end date or the maximum.",
      control: "variable",
    }),
    showCounts: z.boolean().optional().meta({
      title: "Show counts",
      description: "Show how many rows have each value, e.g. North (12).",
    }),
    presets: z.boolean().optional().meta({
      title: "Date presets",
      description:
        "For date ranges: offer relative periods, such as last 30 days, quarter to date, last year and next 90 days.",
    }),
    showAll: z
      .boolean()
      .optional()
      .meta({ title: 'Show "All"', description: "Offer clearing the selection. Default on." }),
  }),
  defaultSize: { w: 3, h: 3 },
};

export const textWidget: WidgetDefinition = {
  type: "text",
  displayName: "Text box",
  description:
    "Static text, plain or Markdown. Never rendered as HTML: raw HTML shows as text, links must be http(s) or mailto, images show their alt text.",
  requiresDataset: false,
  channels: {},
  options: z.strictObject({
    content: z.string().max(20_000).meta({ title: "Text", control: "textarea" }),
    markdown: z.boolean().optional().meta({ title: "Markdown" }),
    fontSize: z.int().min(9).max(72).optional().meta({ title: "Font size" }),
    color: color("Colour"),
    align: z.enum(["left", "center", "right"]).optional().meta({ title: "Alignment" }),
    bold: z.boolean().optional().meta({ title: "Bold" }),
  }),
  defaultSize: { w: 4, h: 2 },
};

const AGGREGATE_WORDS: Record<string, string> = {
  count: "Count of",
  countDistinct: "Distinct",
  avg: "Average",
  min: "Lowest",
  max: "Highest",
};

/** The name of a field as its binding shows it: "Distinct contract", "signed at (month)". */
export function bindingName(
  name: string,
  { aggregate, timeUnit }: Pick<EncodingChannel, "aggregate" | "timeUnit">,
): string {
  const word = aggregate && AGGREGATE_WORDS[aggregate];
  return `${word ? `${word} ` : ""}${name}${timeUnit ? ` (${timeUnit})` : ""}`;
}

/**
 * A title built from what a widget shows, e.g. "Revenue by region", or undefined when its fields
 * are not chosen yet. Editors use it until the user types a title of their own.
 */
export function autoTitle(widget: Pick<Widget, "type" | "encoding" | "options" | "dataset">) {
  const name = (channel: string) => {
    const c = widget.encoding?.[channel];
    return c ? (c.title ?? bindingName(c.field.replaceAll("_", " "), c)) : undefined;
  };
  const join = (...parts: (string | undefined)[]) => {
    const named = parts.filter(Boolean);
    const last = named.pop();
    return named.length ? `${named.join(", ")} and ${last}` : (last ?? "");
  };
  const by = (measure: string | undefined, ...dims: (string | undefined)[]) =>
    measure && dims[0] ? `${measure} by ${join(...dims)}` : undefined;
  const aggregated = (field: string | undefined) => {
    const op = widget.options?.aggregate;
    const word = typeof op === "string" ? AGGREGATE_WORDS[op] : undefined;
    return field && word ? `${word} ${field}` : field;
  };
  let title: string | undefined;
  switch (widget.type) {
    case "line-chart":
    case "area-chart":
    case "bar-chart":
      title = by(name("y"), name("x"), name("series"));
      break;
    case "histogram":
      title = name("measure")
        ? by(aggregated(name("measure")), name("value"))
        : name("value") && `Distribution of ${name("value")}`;
      break;
    case "combo-chart":
      title = by(join(name("y"), name("y2")) || undefined, name("x"));
      break;
    case "scatter-chart":
      title = name("y") && name("x") ? `${name("y")} vs ${name("x")}` : undefined;
      break;
    case "pie-chart":
    case "funnel-chart":
    case "waterfall-chart":
    case "box-plot":
      title = by(name("value"), name("category"));
      break;
    case "treemap":
    case "sunburst":
      title = by(name("value"), name("category"), name("detail"), name("detail2"), name("detail3"));
      break;
    case "sankey":
      title = by(name("value"), name("from"), name("to"));
      break;
    case "region-map":
      title = by(name("value"), name("location"));
      break;
    case "pin-map":
      title = by(name("size"), name("label") ?? name("series")) ?? name("label") ?? name("size");
      break;
    case "timeline":
      title = by(name("label"), name("series")) ?? name("label");
      break;
    case "candlestick-chart":
      title = by(name("close"), name("date"));
      break;
    case "radar-chart": {
      const measures = Object.keys(radarMeasures).flatMap((c) => name(c) ?? []);
      if (measures.length < 3) break;
      const list = join(...measures);
      title = name("series") ? `${list} by ${name("series")}` : list;
      break;
    }
    case "matrix":
    case "heatmap":
      title = by(name("values"), name("rows"), name("columns"));
      break;
    case "kpi":
    case "gauge":
      title = aggregated(name("value"));
      break;
    case "slicer":
      title = name("field");
      break;
    case "table":
      title = widget.dataset;
      break;
  }
  return title ? title.charAt(0).toUpperCase() + title.slice(1) : undefined;
}

export const builtinWidgets: WidgetRegistry = createWidgetRegistry([
  lineChartWidget,
  areaChartWidget,
  barChartWidget,
  histogramWidget,
  boxPlotWidget,
  comboChartWidget,
  scatterChartWidget,
  pieChartWidget,
  funnelChartWidget,
  waterfallChartWidget,
  treemapWidget,
  sunburstWidget,
  sankeyWidget,
  heatmapWidget,
  radarChartWidget,
  regionMapWidget,
  pinMapWidget,
  timelineWidget,
  candlestickChartWidget,
  kpiWidget,
  tableWidget,
  matrixWidget,
  textWidget,
  gaugeWidget,
  slicerWidget,
]);

/** Required channels with no field bound, for "choose fields" placeholders. */
export function missingChannels(widget: Widget, registry: WidgetRegistry): string[] {
  const def = registry.get(widget.type);
  if (!def) return [];
  return Object.entries(def.channels)
    .filter(([channel, spec]) => spec.required && !widget.encoding?.[channel])
    .map(([, spec]) => spec.label);
}

/** Check a widget's type, channels and options against its definition. */
export function validateWidgetConfig(
  id: string,
  widget: Widget,
  registry: WidgetRegistry,
): TaulerIssue[] {
  const base = pointer("widgets", id);
  const def = registry.get(widget.type);
  if (!def) {
    return [
      issue(
        "UNKNOWN_WIDGET_TYPE",
        `Widget type "${widget.type}" is not registered; it will be kept but not rendered.`,
        `${base}/type`,
        { availableTypes: [...registry.keys()] },
        "warning",
      ),
    ];
  }
  const issues: TaulerIssue[] = [];
  if (def.requiresDataset && widget.dataset === undefined) {
    issues.push(
      issue(
        "MISSING_DATASET",
        `Widget type "${def.type}" needs a dataset before it can render.`,
        `${base}/dataset`,
        undefined,
        "warning",
      ),
    );
  }
  const encoding = widget.encoding ?? {};
  for (const [channel, spec] of Object.entries(def.channels)) {
    if (spec.required && !(channel in encoding)) {
      issues.push(
        issue(
          "MISSING_CHANNEL",
          `Widget type "${def.type}" needs a field in "${spec.label}" (${channel}) before it can render.`,
          `${base}/encoding/${channel}`,
          { description: spec.description },
          // Incomplete is not invalid: editors create a visual first and bind fields after.
          "warning",
        ),
      );
    }
  }
  for (const [channel, value] of Object.entries(encoding)) {
    const spec = def.channels[channel];
    if (!spec) {
      issues.push(
        issue(
          "UNKNOWN_CHANNEL",
          `Widget type "${def.type}" has no encoding channel "${channel}".`,
          base + pointer("encoding", channel),
          { availableChannels: Object.keys(def.channels) },
        ),
      );
    } else if (value.type && spec.accepts && !spec.accepts.includes(value.type)) {
      issues.push(
        issue(
          "INVALID_ENCODING_TYPE",
          `Channel "${channel}" does not accept type "${value.type}".`,
          `${base + pointer("encoding", channel)}/type`,
          { accepts: spec.accepts },
        ),
      );
    }
    for (const setting of ["timeUnit", "aggregate"] as const)
      if (spec && value[setting] && !spec[setting])
        issues.push(
          issue(
            "UNUSED_CHANNEL_SETTING",
            `Channel "${channel}" of "${def.type}" ignores ${setting}.`,
            `${base + pointer("encoding", channel)}/${setting}`,
            {
              channels: Object.keys(def.channels).filter((c) => def.channels[c]?.[setting]),
            },
            "warning",
          ),
        );
  }
  const options = def.options.safeParse(widget.options ?? {});
  if (!options.success)
    issues.push(...fromZodError(options.error, `${base}/options`, "INVALID_OPTION"));
  return issues;
}

/**
 * Check that a widget's encoded fields exist in its dataset's fields. Pure: the caller supplies
 * field names (from a query result or schema discovery), so the core needs no data access.
 */
export function validateWidgetFields(
  id: string,
  widget: Widget,
  availableFields: readonly string[],
): TaulerIssue[] {
  const known = new Set(availableFields);
  const issues: TaulerIssue[] = [];
  for (const [channel, value] of Object.entries(widget.encoding ?? {})) {
    if (!known.has(value.field)) {
      issues.push(
        issue(
          "INVALID_FIELD_REFERENCE",
          `Field "${value.field}" does not exist.`,
          `${pointer("widgets", id, "encoding", channel)}/field`,
          { availableFields: [...availableFields] },
        ),
      );
    }
  }
  return issues;
}

/** Machine-readable description of a widget type, including the JSON Schema of its options. */
export function describeWidget(def: WidgetDefinition): Record<string, unknown> {
  return {
    type: def.type,
    displayName: def.displayName,
    description: def.description,
    requiresDataset: def.requiresDataset,
    channels: def.channels,
    options: optionsJsonSchema(def),
    style: styleJsonSchema(),
    defaultSize: def.defaultSize,
    ...(def.clickable ? { clickable: true } : {}),
  };
}

/** JSON Schema of a widget type's options; editors render the format pane from it. */
export function optionsJsonSchema(def: WidgetDefinition): Record<string, unknown> {
  return z.toJSONSchema(def.options, { io: "input" }) as Record<string, unknown>;
}

/** JSON Schema of the container formatting every widget shares. */
export function styleJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(WidgetStyleSchema, { io: "input" }) as Record<string, unknown>;
}
