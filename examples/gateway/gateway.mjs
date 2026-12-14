// Starts the gateway for this example against `docker compose up` databases. A real deployment
// runs `tauler-gateway --config gateway.json` with the variables set by its environment.
import { fileURLToPath } from "node:url";
import { createGateway, gatewayOptions, loadGatewayConfig } from "@tauler/gateway";

const env = {
  // Local throwaway defaults: the read-only role created by seed/postgres.sql.
  TAULER_EXAMPLE_PG_URL: "postgres://tauler_reader:reader@127.0.0.1:55432/tauler",
  TAULER_EXAMPLE_MONGO_URL: "mongodb://127.0.0.1:27018",
  ...process.env,
};
const config = await loadGatewayConfig(
  fileURLToPath(new URL("./gateway.json", import.meta.url)),
  env,
);
const app = await createGateway({ ...gatewayOptions(config), logger: true });
await app.listen({ host: config.host, port: config.port });
