# Data, transforms and *expressions*

Start with a source, shape its rows with transforms, then calculate new fields with expressions.

## Adapters keep native queries

A source names an adapter; a dataset holds that adapter's own query. There is no universal query
language: SQL for PostgreSQL, aggregation pipelines for MongoDB, paths for JSON.

```json
{
  "sources": { "warehouse": { "adapter": "postgres", "connectionRef": "warehouse" } },
  "datasets": {
    "monthly": {
      "source": "warehouse",
      "query": {
        "sql": "select month, region, revenue from sales where ($1::text[] is null or region = any($1))",
        "params": [{ "$var": "region" }]
      }
    }
  }
}
```

Built-in adapters: `memory`, `json`, `csv`, `rest` (in `@tauler/data`), `postgres` and `mongodb`. For
another system, [write an adapter](./adapters).
Each declares its capabilities and validates its config and queries with a schema. The data engine
adds timeouts, cancellation, a row limit (100,000 by default, truncation is reported) and shared
connections.

## Describe the fields

A dataset may describe its fields for editors: `fieldInfo` gives a field a readable label, puts it in
a group and adds a short hint. The editor's field list and field wells show the groups, in the order
they first appear, with ungrouped fields last. The hint shows under the field.

A label replaces the field's name in both places. Choosing a field in the editor also copies its label
to the visual (`title` in the encoding), so automatic titles, legends and KPIs use it. Changing the label
later does not change visuals that already have it. Tables keep showing column names: use a `rename`
transform for those.

```json
"datasets": {
  "contracts": {
    "source": "clm",
    "fieldInfo": {
      "status": { "group": "Contract: Status", "hint": "Where the contract is in its lifecycle." },
      "c_val": {
        "label": "Contract value",
        "group": "Contract: Value",
        "hint": "Total value in EUR.",
        "format": { "style": "currency", "currency": "EUR", "compact": true },
        "origin": "contracts.value"
      }
    }
  }
}
```

- **`format`** is how the field's numbers or dates read in every visual that has no
  [format](./documents) of its own for them. Counts of a field do not take it.
- **`origin`** names the column a field comes from, in any words you like as long as they are the same
  everywhere. Datasets that call one column by different names still
  [filter each other](#filter-other-visuals-on-click).

## Transforms

A dataset may list declarative transforms, applied in order:

| Transform   | Example                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| `select`    | `{ "type": "select", "fields": ["month", "revenue"] }`                                                                      |
| `rename`    | `{ "type": "rename", "fields": { "rev": "revenue" } }`                                                                      |
| `filter`    | `{ "type": "filter", "field": "region", "operator": "in", "value": ["North"] }`                                             |
| `sort`      | `{ "type": "sort", "by": [{ "field": "revenue", "order": "desc" }] }`                                                       |
| `limit`     | `{ "type": "limit", "count": 10 }`                                                                                          |
| `aggregate` | `{ "type": "aggregate", "groupBy": ["region"], "measures": [{ "field": "revenue", "operation": "sum", "as": "revenue" }] }` |
| `calculate` | `{ "type": "calculate", "as": "margin", "expression": "(revenue - cost) / revenue" }`                                       |
| `join`      | `{ "type": "join", "dataset": "customers", "on": [{ "left": "customer", "right": "id" }], "how": "left" }`                  |
| `top`       | `{ "type": "top", "field": "region", "by": "revenue", "count": 5, "other": "Other" }`                                       |
| `bin`       | `{ "type": "bin", "field": "age", "width": 10 }`                                                                            |

Filter operators: `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `in`, `between`, `isEmpty`, `notEmpty`, `isNull`,
`notNull`, and `contains` (case-insensitive text match; never matches empty values). Aggregate operations: `sum`,
`avg`, `min`, `max`, `count`, `countDistinct` (number of different non-empty values), `first`,
`last`.

**Empty values.** `isEmpty` keeps rows without a value or with an empty text (`""`); `notEmpty` keeps the
others. `isNull` and `notNull` look only for a missing value. `null` in a list matches it too:
`{ "operator": "in", "value": ["North", null] }`.

**Between.** `between` takes `[from, to]` and includes both. Either can be a variable, and one that is empty is
no limit. With a date as the last value, the whole of that day counts, also for timestamps:

```json
{ "type": "filter", "field": "signed", "operator": "between", "value": [{ "$var": "from" }, { "$var": "to" }] }
```

**Top N + Other.** `top` keeps the `count` rows with the highest `by` and merges the rest into one
row labelled `other` (default `"Other"`), whose `by` is their sum and whose other fields are empty.
Use it after an `aggregate`, so there is one row per category:

```json
[
  { "type": "aggregate", "groupBy": ["region"], "measures": [{ "field": "value", "operation": "sum", "as": "value" }] },
  { "type": "top", "field": "region", "by": "value", "count": 5 }
]
```

Rows come out highest first, with "Other" last. Category values become text.

**Ranges.** `bin` groups a number into equal ranges and gives one row per range, lowest first, with its
limits in `<field>_from` and `<field>_to`. Choose one of:

- `bins`: at most this many ranges (2 to 1000, default 10). Their width is 1, 2 or 5 times a power of ten,
  so the limits are round and there are often fewer.
- `width`: the exact width. Limits are multiples of it. It is used instead of `bins` when both are there.

`measures` works as in `aggregate`; without it, each range gets its number of rows as `count`.

```json
{
  "type": "bin",
  "field": "age",
  "width": 10,
  "measures": [
    { "operation": "count", "as": "customers" },
    { "field": "revenue", "operation": "avg", "as": "revenue" }
  ]
}
```

- **A value on a limit belongs to the range that starts there**: 20 is in 20 to 30, not in 10 to 20. The highest
  value is no exception, so ratings from 1 to 5 with a width of 1 keep five separate ranges.
- **Ranges without rows are kept**, from the one with the lowest value to the one with the highest. They count
  0; their sum, average, lowest and highest are empty.
- **Empty values, text, `NaN` and infinities** belong to no range. When there are any, they share one last row
  whose limits are empty. Filter with `notNull` on `<field>_from` to drop it.
- One single value gets one range: as wide as `width`, or 1 wide (wider for numbers too large to tell 1 apart).
- A `width` that would make more than 1000 ranges, or ranges too narrow for the precision of the numbers, fails
  with `BIN_WIDTH_TOO_SMALL`.
- A measure cannot be called `<field>_from` or `<field>_to`: that fails with `MEASURE_NAME_TAKEN`.

To draw a distribution, the [histogram](./documents) does this by itself from the rows.

**Periods.** To group the dates of one chart, set a [`timeUnit`](./documents#group-dates-and-summarise-values)
on the chart. To do it in the data, `date_trunc('quarter', signed)` turns a date into the first day of its year, quarter,
month or week, or into the day itself (`'year'`, `'quarter'`, `'month'`, `'week'`, `'day'`), so
grouping by it gives one row per period that still sorts and filters as a date. Weeks start on Monday.
`'day'` drops the time from a timestamp, as written: it does not convert time zones. `quarter(signed)`
gives 1 to 4.

```json
[
  { "type": "calculate", "as": "quarter", "expression": "date_trunc('quarter', signed)" },
  { "type": "aggregate", "groupBy": ["quarter"], "measures": [{ "field": "id", "operation": "countDistinct", "as": "contracts" }] }
]
```

The PostgreSQL adapter pushes `countDistinct` down as `count(distinct …)`; `contains`, `top` and
`bin` run in memory.

## Filter other visuals on click

A click sets a variable, and datasets filter on it. In the editor, **Filter other visuals** in a visual's
_On click_ settings sets up all of it in one step. In code, `crossFilterCommands` returns the same commands:

```ts
import { crossFilterCommands } from "@tauler/core";

dashboard.transaction(crossFilterCommands(dashboard.document, "contracts-by-region", "x"));
```

It adds a variable, makes the click set it and adds a filter to each dataset that has the clicked field:

- A field with an `origin` is looked for by it, so `region_name` in one dataset can filter `area` in another.
- A field without one is looked for by its name, in datasets of the same source. Pass `fields`, the names each
  dataset has, for those that `fieldInfo` does not list.
- The clicked visual's own dataset is filtered only if another visual uses it too. The clicked visual then shows
  only the selection as well, until a second click; give the others a dataset of their own to avoid that.
- For a chart grouped by a `timeUnit`, it adds two dates and a `between` filter: a click on "2026-Q2" keeps the
  rows from 1 April to 30 June, whatever the other datasets group by.

## Calculated fields

`calculate` adds (or replaces) a field computed from a small, safe expression language. It is
parsed and evaluated by Tauler itself: no `eval`, no property access, no loops, only these
functions.

```text
revenue - cost
if(orders > 0, round(revenue / orders, 2), null)
concat(upper([sales region]), " ", year(month))
```

- **Fields:** `revenue`, or `[name with spaces]`.
- **Literals:** numbers, `'strings'` or `"strings"`, `true`, `false`, `null`.
- **Operators:** `+ - * / %`, `= != < <= > >=` (also `==`, `<>`), `and`, `or`, `not`, parentheses.
- **Functions:** `if`, `coalesce`, `is_null`, `round`, `abs`, `floor`, `ceil`, `sqrt`, `min`,
  `max`, `lower`, `upper`, `trim`, `length`, `concat`, `year`, `month`, `day`, `quarter`,
  `date_trunc`.
- **Nulls behave like SQL:** `null + 1` is `null`, division by zero is `null`, comparisons with
  `null` are `null`. Results are never `NaN` or `Infinity`.

Invalid expressions are reported when the document is validated, with the character position.

## Joins across sources

`join` combines a dataset with another dataset, from any source: orders in PostgreSQL with
customers in MongoDB or a CSV file. The engine runs both (with the same variables and
cancellation) and hash-joins in memory.

- `how`: `inner` (default) keeps matching rows; `left` keeps every row of this dataset.
- `fields`: which fields to take from the other dataset (default: all but the join keys).
  Names that already exist get the other dataset's id as a suffix.
- Null keys never match. The output is capped at the engine's row limit (`JOIN_TOO_LARGE`).
- A dataset cannot join itself, directly or through others (`JOIN_CYCLE`).

## Push-down

Adapters that support it run the leading transforms in the database instead of in memory:

- **PostgreSQL:** filters, `select`, `aggregate` (sum, avg, min, max, count), `sort` and `limit`
  become `WHERE`, `GROUP BY`, `ORDER BY` and `LIMIT` around your SQL, with values as parameters.
- **MongoDB:** filters, `select`, `sort` and `limit` become `$match`, `$project`, `$sort` and
  `$limit` stages.

Push-down stops at the first transform the database would treat differently, and everything after
it runs in memory, so the result is the same either way. Calculated fields, ranges and joins always run in
memory. One difference: a mistyped field in a pushed MongoDB filter matches nothing instead of
reporting `INVALID_FIELD_REFERENCE`.
