# Write an *adapter*

An adapter lets datasets read from a system Tauler does not know: an internal API, a warehouse, saved
queries of your product. It is one object; the data engine adds timeouts, row limits, cancellation, shared
connections and the [transforms](./data#transforms).

If your backend already runs the queries, you may not need one: any object with
`runDataset(document, datasetId, { signal, variables })` can be the viewer's `provider`.

## An example

This adapter reads tickets from an HTTP API:

<<< ../../../packages/data/src/adapters.test.ts#adapter{ts}

Register it next to the built-in ones, and resolve its connections on the server or wherever the
credentials live:

```ts
import { createDataEngine, memoryAdapter } from "@tauler/data";

const engine = createDataEngine({
  adapters: [memoryAdapter, ticketsAdapter],
  connections: (ref) =>
    ref === "support"
      ? { baseUrl: "https://tickets.example.com/api/", token: process.env.TICKETS_TOKEN }
      : undefined,
});
```

For a gateway, pass `adapters` and `connections` to `createGateway`.

## What to return

`query` returns a `DataFrame`: `fields`, one array per field in `columns`, and `rowCount`.

| Type        | Values                                                                               |
| ----------- | ------------------------------------------------------------------------------------ |
| `string`    | Text                                                                                 |
| `integer`   | Whole numbers                                                                        |
| `number`    | Numbers, never `NaN` or an infinity                                                  |
| `boolean`   | `true` and `false`                                                                   |
| `date`      | `"2026-04-02"`: a calendar day, the same in every time zone                          |
| `timestamp` | `"2026-04-02T09:30:00Z"`: an ISO time; without a zone it is read as written          |
| `json`      | Anything else that JSON can hold: shown as text, not used in charts                  |
| `null`      | A column without any value                                                           |

- An empty value is `null`, and its field is `nullable`. Never `undefined` or a `Date`: a frame is JSON.
- **Say the types when you know them**, as the example does. `fromRows(rows)` works them out from the values,
  which is shorter, but a column that happens to be empty then has the type `null`.
- Return at most `maxRows` rows and pass `signal` on to whatever waits.

`discover` returns a `SourceDescription`: the collections a source has, each with its fields and a `query`
that selects it. The editor and agents start from those. For a new report with all of them,
`starterDocument` makes one dataset per collection:

```ts
import { starterDocument } from "@tauler/data";

const document = starterDocument({ title: "Support" }, [
  { adapter: "tickets", connectionRef: "support", description },
]);
```

**Labels, groups, hints and formats of fields** are not part of an adapter's answer. They belong to the
dataset, in [`fieldInfo`](./data#describe-the-fields), because two datasets can show the same column
differently.

## Schemas

`configSchema` and `querySchema` take any [Standard Schema](https://standardschema.dev): Zod, Valibot,
ArkType, or an object of your own with a `~standard` property. A query that does not pass is reported as
`INVALID_QUERY` with the path of each problem.

Agents learn what a query looks like from its JSON Schema. Tauler makes it from Zod 4 schemas; for others,
add `queryJsonSchema`. `queryGuide` tells agents what no schema can, such as which tables to prefer: it is part
of what `list_connections` answers.

## Test it

`adapterContractProblems` runs an adapter through what the engine expects of it and returns the failures.
Call it from any test runner:

<<< ../../../packages/data/src/adapters.test.ts#contract{ts}

## Push-down

With `pushDown(query, transforms)` an adapter takes over the first transforms of a dataset, so that the source
filters and groups instead of Tauler. Return the new query and how many transforms it includes; the engine
runs the rest. Pass values as parameters, never as query text, and only take what gives the same rows.
