# Dashboard *documents*

A dashboard is one JSON object, versioned by an integer `schemaVersion` (currently `1`):

```json
{
  "schemaVersion": 1,
  "id": "sales-overview",
  "metadata": { "title": "Sales overview" },
  "sources": { "salesFile": { "adapter": "json", "connectionRef": "sales-json" } },
  "datasets": {
    "byRegion": {
      "source": "salesFile",
      "query": { "path": "rows" },
      "transforms": [
        {
          "type": "aggregate",
          "groupBy": ["region"],
          "measures": [{ "field": "revenue", "operation": "sum", "as": "revenue" }]
        }
      ]
    }
  },
  "widgets": {
    "regions": {
      "type": "bar-chart",
      "title": "Revenue by region",
      "dataset": "byRegion",
      "encoding": { "x": { "field": "region" }, "y": { "field": "revenue" } }
    }
  },
  "layout": {
    "type": "grid",
    "columns": 12,
    "rowHeight": 72,
    "items": [{ "widgetId": "regions", "x": 0, "y": 0, "w": 6, "h": 4 }]
  }
}
```

- **Maps keyed by id**, so JSON Pointers such as `/widgets/regions/encoding/y/field` stay stable. These ids
  start with a letter; the dashboard's own `id` may start with a digit, so it can be a UUID.
- **Strict objects:** unknown keys are errors, so a typo fails loudly.
- **No secrets, no URLs:** a source names an adapter and a `connectionRef`; the host resolves it.
- **Portable visuals:** widgets use Vega-Lite-style encodings, never chart-library options.
- **Reports:** optional `pages`, `variables` (`{ "$var": "id" }` placeholders, bound as typed
  values, never as query text) and click interactions for cross-filtering.

Widget types: line, area, bar, histogram, box plot, line-and-column (combo), scatter, pie/doughnut, funnel, waterfall, treemap, sunburst, sankey, heatmap, radar, region map, pin map, timeline, candlestick, KPI, gauge,
table, matrix (pivot), text and slicer. Each has a JSON Schema for its options;
`describeWidget()` returns it for editors and agents.

A **text** box shows plain text, or Markdown (CommonMark) with `"markdown": true`:

```json
{ "type": "text", "options": { "content": "## Notes\n\nFigures **exclude** VAT.", "markdown": true } }
```

Markdown never becomes HTML: raw HTML shows as text, links open in a new tab and must be
`http(s)` or `mailto` (others show as plain text), and images show their alt text instead of
loading. Tables, task lists and strikethrough (GitHub extensions) are not supported.

### Group dates and summarise values

A field on a chart, matrix or heatmap can say how to group it, so that one dataset of rows feeds visuals with
different groups:

```json
{
  "type": "bar-chart",
  "encoding": {
    "x": { "field": "signed", "timeUnit": "quarter" },
    "y": { "field": "contract", "aggregate": "countDistinct" }
  }
}
```

- **`timeUnit`** on a category (`year`, `quarter`, `month`, `week` or `day`) groups dates. Periods are in order and
  read "2026", "2026-Q2" or "2026-04"; weeks and days read as their first day. Line and area charts keep a
  time axis.
- **`aggregate`** on a measure (`sum`, `avg`, `min`, `max`, `count`, `countDistinct`, `first`, `last`) combines
  the rows of each group. The default is the sum. A channel that can take neither gives an
  `UNUSED_CHANNEL_SETTING` warning.
- Titles say it: "Distinct contract by signed (quarter)", or with a `title` your own words.

This groups the rows the browser has. For more rows than the engine's limit, group them in the dataset.

### Slicers

A **date range** is a slicer with `style: "date-range"` that sets two `date` variables, one for
the start (`variable`) and one for the end (`endVariable`). Datasets filter on them like any other
variable, and an empty date skips its filter:

```json
"transforms": [
  { "type": "filter", "field": "day", "operator": "between", "value": [{ "$var": "from" }, { "$var": "to" }] }
]
```

The last day counts whole, also for timestamps.

With `"presets": true` the date range also offers relative periods: last 7 and 30 days;
month, quarter and year to date; last 12 months; last month, quarter and year; this quarter; and
next 30 and 90 days. "Last" and "next" days include today. Each sets both dates from today's
date when it is picked, in the viewer's time zone; the dates do not move on their own later.

To open a report on such a period, make it the variables' `default`. It is worked out each time the
report opens:

```json
"variables": {
  "from": { "type": "date", "default": { "$period": "last-month", "bound": "start" } },
  "to": { "type": "date", "default": { "$period": "last-month", "bound": "end" } }
}
```

A **number range** (`style: "number-range"`) works the same way with two `number` variables and
`gte` / `lte` filters. Its inputs apply on Enter or when they lose focus. With a field, they show
the field's lowest and highest values as hints.

A list, buttons or dropdown slicer with `"showCounts": true` shows how many rows of its dataset
have each value, e.g. "North (12)". When the variable is a list, rows without a value can be picked too, as
"(Blank)"; with a single value, empty means that nothing is picked.

A slicer may use a dataset that its own variable filters: it runs it without that filter, so it always offers
every value. That holds for `filter` transforms. A query that uses the variable itself gets it as always.

**Value labels.** `theme.labels` sets how empty and true/false values read, everywhere text is
shown: table cells, matrix headers, chart categories and series, slicers. The defaults are `—` for
empty table cells, `(Blank)` elsewhere, and `true` / `false`:

```json
"theme": { "mode": "light", "labels": { "empty": "(No owner)", "true": "Yes", "false": "No" } }
```

Labels change only the text: clicks and slicers still set the raw value (`true`, not `"Yes"`).

A **histogram** (`histogram`) shows how the values of a number are distributed: it groups the rows into equal
ranges and draws one bar per range, touching the next. Give it the rows themselves, not totals:

<PlotFigure name="histogram" />

```json
{
  "type": "histogram",
  "encoding": { "value": { "field": "age" } },
  "options": { "width": 10 }
}
```

`bins` sets the most ranges to make (default 10) and `width` their exact width; both follow the rules of the
[`bin` transform](./data#transforms), so a value on a limit belongs to the range that starts there and ranges
without rows stay, as a gap. Bars count rows; with a `measure` field they show its sum, or another `aggregate`.
Limits are written in the reader's number format with the decimals they need; `xAxis.format` changes it. Rows
without a number are counted under the chart, and so is a dataset cut at the engine's row limit: a note says
that only part of the data is shown.

For more rows than that limit, group them in SQL or a pipeline into narrow ranges, and let the histogram add
them up: with `value` on the lower limit, `measure` on the count and a `width` that is a multiple of the narrow
one, the counts are the same as from the rows, except that a range without rows is empty instead of 0. Compute
the limits as exact decimals (`numeric` in SQL): a floating-point limit such as `3 * 0.7` can fall just below
its range. A `bar-chart` can also show the output of a `bin` transform.

Clicking a bar does nothing: a click sets one variable and a range needs two. To filter by a range, use a
`number-range` slicer.

A **box plot** (`box-plot`) compares how a number spreads in each category. It works everything out from the
rows, so give it the rows themselves, not totals or averages:

<PlotFigure name="box-plot" />

```json
{
  "type": "box-plot",
  "encoding": { "category": { "field": "team" }, "value": { "field": "days_open" } }
}
```

- **Box:** from the lower to the upper quartile, with a line at the median. Quartiles interpolate between the two
  nearest values, like `percentile_cont` in PostgreSQL and `QUARTILE.INC` in spreadsheets; other tools may
  use another rule and differ slightly with few rows.
- **Whiskers:** to the lowest and highest values within 1.5 times the height of the box from its ends. A value
  exactly at that distance is inside.
- **Outliers:** values beyond the whiskers, one dot each. Dots too close to tell apart, under 1/200 of the
  height, are drawn once, so many outliers stay fast; the tooltip has their number and range.

The tooltip also has the number of rows, because a box of three rows looks like one of three thousand. A
category without numbers keeps its place, without a box, and rows without a number are counted under the chart.
When the dataset was cut at the engine's row limit a note says that only part of the data is shown: filter it,
or work out the quartiles in SQL and show them in a table. A `limit` step of the dataset gives no note. The axis
does not have to start at zero; set `yAxis.min` for that. A click sets the category.

A **funnel** (`funnel-chart`) shows the stages of a process in the order the data lists them; sort
the dataset to change it. Rows of one stage are summed. Labels show each stage's value and the
percentage kept from the stage before it; the tooltip adds the percentage of the first stage:

<PlotFigure name="funnel" />

```json
{
  "type": "funnel-chart",
  "encoding": { "category": { "field": "stage" }, "value": { "field": "deals" } },
  "options": { "labels": { "content": "all" }, "format": { "style": "number" } }
}
```

A **waterfall chart** (`waterfall-chart`) shows how rises and falls add up: each bar starts where the last one
ended, in the order of the data, and a last bar shows the total.

<PlotFigure name="waterfall" />

```json
{
  "type": "waterfall-chart",
  "encoding": { "category": { "field": "step" }, "value": { "field": "amount" } },
  "options": { "total": { "label": "Closing balance" }, "dataLabels": { "show": true } }
}
```

- The value is the **change** of each step, not the balance after it. The first step rises or falls from zero.
- Rows of one step are summed, at its first place in the data. Sort the dataset to change the order.
- **Rises are hollow, falls filled and the total striped**, so colour is not needed to tell them apart, and the
  labels of rises start with a plus. `bars.riseColor`, `fallColor` and `totalColor` change the colours. In bars a few
  pixels wide or high the fill is hard to see; show `dataLabels` when steps are small next to the balance.
- The running total can cross zero and be negative. The tooltip has the change and the running total.
- A step without any number keeps its place, without a bar, and changes nothing. Rows without a number are
  counted under the chart, and a note says when the dataset was cut at the engine's row limit.
- `"total": { "show": false }` removes the last bar. Subtotals between steps are not supported.

A click sets the step; clicking the total does nothing.

A **treemap** (`treemap`) shows parts of a total as rectangles. `category` splits the value once; up to three
more levels, `detail`, `detail2` and `detail3`, split each part again, under a header with its name and in the
colour of its category. Rows are summed, and totals of zero or less are left out because they have no
area. A click can set a variable from any level:

<PlotFigure name="treemap" />

```json
{
  "type": "treemap",
  "encoding": {
    "category": { "field": "category" },
    "detail": { "field": "product" },
    "value": { "field": "revenue" }
  },
  "interactions": { "click": { "variable": "product", "channel": "detail" } }
}
```

A **sunburst** (`sunburst`) shows the same levels as rings, from the centre out: the ring around a part splits
it. It takes the same channels as a treemap, so a widget can change from one to the other. Two or more levels
make it worth it:

<PlotFigure name="sunburst" />

```json
{
  "type": "sunburst",
  "encoding": {
    "category": { "field": "continent" },
    "detail": { "field": "country" },
    "detail2": { "field": "city" },
    "value": { "field": "revenue" }
  },
  "options": { "seriesColors": { "Europe": "#28675e" } }
}
```

- **Uneven depth:** a row whose last levels are empty belongs to the part where it ends. In a sunburst the rings
  around that part stay empty; a treemap shows it as a rectangle named as an empty value, next to the other
  details. An empty level between two that have a value is a part of its own, named as an empty value.
- **Equal names:** the same name under two parents makes two parts. Both are selected together when a click
  sets that level, because the variable holds only the name.
- **Zero, negative and missing amounts:** rows are summed first, negative amounts included. A total of zero or
  less is left out, and the level above adds up the others. A note under both charts counts those parts and the
  rows without a number, and says when the dataset was cut at the engine's row limit.
- **Labels** are cut to the width of their ring and left out of parts too thin for them, and of small widgets;
  the tooltip has the whole path and the value. Parts are in order of size, clockwise from the top.
- **Clicks:** when the widget sets a variable on click, that is all a click does. Otherwise, in a sunburst with
  two or more levels, a click on a part zooms in on it and a click on the centre goes back. The zoom is not saved, and ends when the data or the size of the widget changes.

A **sankey diagram** (`sankey`) shows how an amount flows between places, for example from a budget to
departments and on to projects. Each row is a flow `from` one place `to` another, drawn as a band as wide as
its amount:

<PlotFigure name="sankey" />

```json
{
  "type": "sankey",
  "encoding": {
    "from": { "field": "source" },
    "to": { "field": "target" },
    "value": { "field": "amount" }
  },
  "options": { "labels": { "content": "all" }, "format": { "compact": true } },
  "interactions": { "click": { "variable": "source", "channel": "from" } }
}
```

- **Steps:** a name that is in both fields is one place, so rows `A → B` and `B → C` make a path of two steps.
  A bar is as high as the larger of what comes into its place and what leaves it.
- **Adding up:** rows with the same pair are summed, negative amounts included. A flow whose total is zero or
  less has no width: it is left out and counted under the chart. So are rows without a number and rows from a
  place to itself.
- **Circles:** flows that come back to where they started (`A → B → A`) cannot be drawn. A message names the
  places of one such loop in place of the chart. Filter one of its flows out, or give the place a different name
  in each step, such as "Returned stock". Empty values count as one place, so rows with an empty `from` and
  others with an empty `to` can also make a circle.
- **Many flows:** at most 500 flows between 100 places are drawn, the largest ones, and a note says how many
  there are. Labels that would overlap are left out; the tooltip has them.
- A note also says when the dataset was cut at the engine's row limit.

A click sets one variable from `from` or from `to`. Clicking a band sets that side of it; clicking a bar sets
its place, if any flow leaves it (for `from`) or reaches it (for `to`).

A **heatmap** (`heatmap`) colours a grid of two categories by a measure. It takes the same channels
as a matrix, but both `rows` and `columns` are required, and they keep the order of the data. Rows
of one cell are summed, or combined with `aggregate`; cells without data stay empty. `colorScale`
sets the colours and, optionally, fixed ends; `dataLabels` writes the value in each cell. A click
can set a variable from the row or the column:

<PlotFigure name="heatmap" />

```json
{
  "type": "heatmap",
  "encoding": {
    "rows": { "field": "weekday" },
    "columns": { "field": "hour" },
    "values": { "field": "visits" }
  },
  "options": { "aggregate": "avg", "colorScale": { "min": "#fbe9e2", "max": "#bf452a" } }
}
```

A **radar chart** (`radar-chart`) compares series across three to eight measures. Each measure is a
channel with its own axis: `value`, `value2` and `value3` are required, `value4` to `value8`
optional. `series` draws one shape per value; a click on a shape can set a variable from it. Every
axis runs to a round number at or above its highest value, so measures in different units can share the
chart. When all measures use one scale, such as ratings, set `max` to give every axis the same end
(a higher value extends them all):

<PlotFigure name="radar" />

```json
{
  "type": "radar-chart",
  "encoding": {
    "series": { "field": "supplier" },
    "value": { "field": "quality", "title": "Quality" },
    "value2": { "field": "price", "title": "Price" },
    "value3": { "field": "delivery", "title": "Delivery" }
  },
  "options": { "aggregate": "avg", "max": 5 }
}
```

A **region map** (`region-map`) colours the countries of the world, or the regions of a map the app
adds, by a measure. Rows of one country are summed, or combined with `aggregate`. Countries without
a value are hatched, so they never look like a zero:

<PlotFigure name="region-map" />

```json
{
  "type": "region-map",
  "encoding": { "location": { "field": "country" }, "value": { "field": "revenue" } },
  "options": { "colorScale": { "min": "#fbe9e2", "max": "#bf452a" }, "format": { "compact": true } },
  "interactions": { "click": { "variable": "country", "channel": "location" } }
}
```

`location` takes ISO 3166 codes of two or three letters (`ES`, `ESP`), English names, and common
aliases such as `UK`, `Ivory Coast` or `Korea, Rep.`. Case, accents and extra spaces make no
difference, but nothing is guessed: values that match no country are counted and listed under the
map. A click sets the value as the data writes it. If the data writes one country in several ways,
their rows are combined on the map, but a click sets only the first of them: use one spelling to
filter by country.

The borders come from [Natural Earth](https://www.naturalearthdata.com/) (public domain, 1:50m,
version 5.1.2), simplified for small sizes and bundled with `@tauler/react`: nothing is fetched from
another site, and the file loads only when a map is shown. Like any world map, **it takes a position
on disputed borders**: Natural Earth draws who controls a territory in practice. Kosovo, Northern
Cyprus, Palestine, Somaliland and Taiwan, for example, are regions of their own; Crimea is drawn as
part of Russia, the Golan Heights as part of Israel, and most of Western Sahara as part of Morocco. Overseas regions that are part of a country, such as French
Guiana, take its colour; their own codes (`GF`, `GP`, `MQ`, `RE`, `YT`, `BQ`, `SJ`) match nothing.
Antarctica and a few very small places, such as Gibraltar and Tokelau, are not on the map.

To use other borders, or other regions such as provinces, register maps in code. Documents name one
in `options.map` (default `world`); they can never carry a map, a URL or an SVG:

```tsx
import { builtinMaps, builtinRenderers, mapRenderers } from "@tauler/react";

// Outside your components: each call makes new renderers.
const renderers = {
  ...builtinRenderers,
  ...mapRenderers({
    ...builtinMaps, // leave it out, or add your own "world", to replace the built-in map
    provinces: async () => (await import("./provinces.json")).default,
  }),
};

<DashboardViewer document={document} provider={provider} renderers={renderers} />;
```

A map is a GeoJSON `FeatureCollection` of polygons in longitude (-180 to 180) and latitude. The `name` property of
each feature is its label and what the data must match; an optional `aliases` list adds codes or other
spellings. Loading is up to your code, so treat the file as trusted code of your app.

A **pin map** (`pin-map`) puts one circle per row at its latitude and longitude. `label` names the
places, `series` colours them and `size` sets the area of each circle:

<PlotFigure name="pin-map" />

```json
{
  "type": "pin-map",
  "encoding": {
    "latitude": { "field": "lat" },
    "longitude": { "field": "lon" },
    "label": { "field": "shop" },
    "series": { "field": "kind" },
    "size": { "field": "revenue" }
  },
  "options": { "labels": { "show": true }, "format": { "style": "currency", "currency": "EUR" } },
  "interactions": { "click": { "variable": "shop", "channel": "label" } }
}
```

Coordinates are decimal degrees (WGS 84), as numbers or as text with a decimal point. Rows whose
coordinates are missing or out of range are counted under the map, never drawn at 0, 0; so are rows
outside the map, such as Antarctica on the built-in one. Rows are not combined: group them in the
dataset first to get one circle per place. A missing, zero or negative size is drawn as the smallest
circle. The map is drawn in the browser as SVG, which suits a few thousand rows; aggregate or limit
larger datasets. Addresses are not looked up, and there are no street or satellite backgrounds.
`options.map` names a map the app adds, as above.

**Zoom and pan.** Both maps have buttons to zoom in and out, up to 32 times, and to move the map once
it is zoomed in. The buttons work with a mouse, touch or the keyboard. A zoomed map can also be
dragged with a mouse. In the viewer, the wheel and touch gestures always scroll the page. The
position stays when the data changes, but is not saved in the document.

**Screen readers** get the number of places with data and a list of up to 50 of them,
largest first and with any value, in place of the drawing. Add a table for the full list. Clicking a
region or a pin needs a pointer: add a slicer on the same variable for keyboard users.

A **timeline** (`timeline`) draws one bar per row from a `start` date to an `end` date, a Gantt chart,
under an axis that stays in view. It suits contracts: sort the dataset by end date to see first what
ends soon. `series` colours the bars and fills the legend, and the tooltip shows both dates:

<PlotFigure name="timeline" />

```json
{
  "type": "timeline",
  "encoding": {
    "label": { "field": "contract" },
    "start": { "field": "start_date" },
    "end": { "field": "end_date" },
    "series": { "field": "status" }
  },
  "interactions": { "click": { "variable": "contract", "channel": "label" } }
}
```

A line marks the start of today in the viewer's time zone, so a bar that stops left of it has ended.
The axis always reaches the line; `"today": false` removes it and fits the axis to the data.

- **No end date** (empty): the bar is striped, ends in an arrow and runs to the end of the axis. Data
  that writes a far date instead, such as `9999-12-31`, stretches the axis to that date; turn it
  into an empty value with a `calculate` transform: `if(ends = '9999-12-31', null, ends)`.
- **Rows that cannot be drawn** are counted under the timeline, with their names: those without a start
  date, with a date that cannot be read (only ISO dates can, such as `2026-03-31`, and `2026-02-30`
  is none), or that end before they start.
- **Long lists** scroll under the axis and render only the rows in view. The list is one Tab stop: the
  arrow keys, Page Up, Page Down, Home and End move through the rows, which show and read out their
  dates, and Enter or Space clicks one. Screen readers get the full row count.
- **Time zones:** a date without a time is a calendar day for every viewer and never moves. An end date
  includes its whole day, as in a date range slicer. Timestamps are exact moments: those with a time
  zone are shown in the viewer's, as on the time axis of a line chart, so `2026-03-31T00:00:00Z` is
  still 30 March in New York. For whole days, use a date field.

A **candlestick chart** (`candlestick-chart`) shows the opening, highest, lowest and closing price of each
period, one candle per row:

<PlotFigure name="candlestick" />

```json
{
  "type": "candlestick-chart",
  "encoding": {
    "date": { "field": "day" },
    "open": { "field": "open" },
    "high": { "field": "high" },
    "low": { "field": "low" },
    "close": { "field": "close" }
  },
  "options": { "yAxis": { "format": { "style": "currency", "currency": "EUR" } } }
}
```

A candle is **hollow when the price rises and filled when it falls**, so colour is not needed to tell them
apart; `candles.riseColor` and `candles.fallColor` change the colours. That takes about 5 pixels per
candle: when there are more candles than fit, around 100 in a widget of half the page, all are drawn in one
colour, and as plain lines when there are even more, and a note under the chart says so. Make the widget
wider or filter to fewer days to see rises and falls; the tooltip always has the four prices. When the price
ends where it opened, it is a flat line. Candles are put in order of date, and days without one, such as weekends, take
no room. Rows are not combined: filter the dataset to one instrument. Rows without a date that can be read
(as in a timeline), without all four prices, or whose lowest and highest prices do not enclose the
others are counted under the chart. Dates follow the same rules as in a timeline, and a click sets the
date. The labels of times have no seconds, so periods shorter than a minute share a label. Like the pin
map, it suits a few thousand rows.

**KPI comparison.** Give a KPI a `date` field and a comparison period. It then shows this month,
quarter or year so far and the change from the same days of the previous one, e.g. "▲ 12.5% vs
last quarter". A `target` adds a line comparing the value with it. `higherIsBetter` (default
`true`) picks whether a rise is coloured as good or bad. Periods use the viewer's local calendar.

```json
{
  "type": "kpi",
  "encoding": { "value": { "field": "contract_id" }, "date": { "field": "signed" } },
  "options": { "aggregate": "countDistinct", "comparison": { "period": "quarter", "target": 120 } }
}
```

**Number formats.** `"compact": true` shortens large numbers in any style, so
`{ "style": "currency", "currency": "USD", "compact": true }` shows `$1.2B`. `"style": "date"`
shows date values in the reader's locale. Tables take a format per column in `columnFormats`,
which overrides `numberFormat` for that column:

```json
"options": { "columnFormats": { "value": { "style": "currency", "currency": "EUR" }, "signed": { "style": "date" } } }
```

A field can have a format for every visual: see [`fieldInfo`](./data#describe-the-fields).

Any widget can have a `description`, shown under its title.

**Table pages.** `"pageSize": 25` shows a table 25 rows at a time, with Previous and Next. Without it a table is
one scrolling list of the first 200 rows, or `maxRows`.

Charts with a click interaction dim what is not selected; matrix row headers set the variable
when the click channel is `rows`.

A click can set a range: `variable` gets its start and `endVariable` its end. For a period, those are its first and
last day, and a second click clears both. A date range slicer on the same two variables follows along.

```json
"interactions": { "click": { "channel": "x", "variable": "from", "endVariable": "to" } }
```

To filter other visuals this way in one step, see [Data](./data#filter-other-visuals-on-click).

### Exploring a dashboard

Hover over a chart to inspect values. Select a legend entry to hide or restore a series.
In the viewer, use **Expand** to inspect a chart, map, timeline, gauge, table or matrix at a larger size.
Selections still filter the report. Press **Escape** to return. Motion follows your system
preferences.

Bind a KPI's `date` field to see its trend alongside the value. Move across the line or
use the arrow keys to inspect dates. Tauler groups matching dates using the KPI's own
aggregation and switches to months or years for long histories. Trends need at least two
numeric points and enough space beside a left- or right-aligned value.

Select a table heading to sort ascending, descending, then return to source order.
Sorting applies to all loaded rows before the display limit. It stays local to that view
and leaves the dataset and exported JSON unchanged.

## Many categories

Charts are for a few categories that can be told apart. With thousands, for example an ID column as the category,
they draw only some, and a note under the chart says how many there are:

- **Box plot, funnel and radar:** the first 1000 in the order of the data.
- **Waterfall:** the first 1000 steps, then the others as one step, so that the total is right.
- **Pie:** the 1000 largest slices, then the others as one, so that the percentages are right.
- **Treemap and sunburst:** the 1000 largest parts, then the others of each group as one, so that sizes are right.
- **Line, area, bar and scatter:** the first 1000 series. Their categories and points are all drawn, and so is a
  value for every category in every series: with the same ID as both, 2000 take seconds.
- **Pin map:** the pins of the first 1000 groups.

To choose what is shown, use a `top` step in the dataset, which keeps the largest and merges the rest into
"Other", or filter or group the data.

## Commands

Every change is a command. Commands validate their payload and the resulting document, run
atomically in transactions, can be undone, and can be checked against an expected revision:

```ts
const result = dashboard.transaction(
  [{ type: "widget.update", payload: { id: "regions", changes: { title: "By region" } } }],
  { expectedRevision: 12, dryRun: true },
);
```

There are 24 built-in commands (sources, datasets, widgets, layout, pages, variables, theme,
metadata). `describeCommands()` returns each payload as JSON Schema; `tauler schema commands`
prints them.

Failures are structured issues with a `code`, a JSON Pointer `path` and `details`:

```json
{
  "code": "INVALID_FIELD_REFERENCE",
  "path": "/widgets/revenue/encoding/y/field",
  "message": "Field \"revnue\" does not exist.",
  "details": { "availableFields": ["month", "revenue"] }
}
```
