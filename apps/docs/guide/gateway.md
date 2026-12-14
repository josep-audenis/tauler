# Gateway

Browsers must never see database credentials. The gateway runs datasets on the server, from
connections its operator configured, and serves the results over HTTP. Viewers and editors use
it through `createHttpProvider`:

```tsx
import { createHttpProvider } from "@tauler/data";

const provider = createHttpProvider({
  url: "https://data.example.com",
  headers: { authorization: `Bearer ${token}` },
});
<DashboardViewer document={doc} provider={provider} />;
```

## Configuration

```json
{
  "host": "0.0.0.0",
  "port": 4280,
  "auth": { "tokens": [{ "$env": "TAULER_GATEWAY_TOKEN" }] },
  "corsOrigins": ["https://reports.example.com"],
  "connections": {
    "warehouse": {
      "adapter": "postgres",
      "config": { "connectionString": { "$env": "PG_URL" } }
    }
  }
}
```

- Secrets are written as `{ "$env": "VARIABLE" }` and never appear in responses or logs.
- Documents refer to connections by `connectionRef`; a document cannot point a source at another
  host or adapter (`UNKNOWN_CONNECTION`, `CONNECTION_ADAPTER_MISMATCH`).
- Tokens must be at least 16 characters. `"auth": "none"` is allowed only on a loopback host.
- Queries run read-only: PostgreSQL in a `READ ONLY` transaction, MongoDB pipelines without
  write stages. Use read-only database users anyway.

Run it with `tauler-gateway --config tauler-gateway.json`.

## Docker

```sh
docker build -f docker/gateway.Dockerfile -t tauler-gateway .
docker run -p 4280:4280 \
  -v ./gateway.json:/etc/tauler/gateway.json:ro \
  -e TAULER_GATEWAY_TOKEN=… -e PG_URL=postgres://reader:…@db:5432/sales \
  tauler-gateway
```

The image runs as the unprivileged `node` user, reads its config from
`/etc/tauler/gateway.json` and has a health check on `GET /v1/health` (no authentication). It
listens on port 4280; if your config uses another port, change the published port and the health
check. No image is published to a registry yet.

## HTTP API

| Endpoint                    | Purpose                                                             |
| --------------------------- | ------------------------------------------------------------------- |
| `GET /v1/health`            | Liveness, no authentication.                                        |
| `GET /v1/capabilities`      | Adapters with their query schemas, and configured connection names. |
| `POST /v1/datasets/run`     | `{ document, datasetId, variables? }` → rows or structured issues.  |
| `POST /v1/sources/describe` | `{ document, sourceId }` → collections and fields of one source.    |
