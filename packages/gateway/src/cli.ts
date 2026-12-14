#!/usr/bin/env node
import { parseArgs } from "node:util";
import { gatewayOptions, loadGatewayConfig } from "./config.js";
import { bearerAuth, createGateway } from "./gateway.js";

const SHUTDOWN_GRACE_MS = 10_000;

const { values } = parseArgs({
  options: {
    config: { type: "string", short: "c", default: "tauler-gateway.json" },
    help: { type: "boolean", short: "h" },
  },
});

if (values.help) {
  console.log(`Usage: tauler-gateway [--config tauler-gateway.json]

Serves dashboard datasets over HTTP. Connections and credentials come from the config file;
write secrets as { "$env": "VARIABLE" }.`);
  process.exit(0);
}

try {
  const config = await loadGatewayConfig(values.config);
  const app = await createGateway({
    ...gatewayOptions(config),
    ...(config.auth === "none" ? {} : { authorize: bearerAuth(config.auth.tokens) }),
    logger: true,
  });
  if (config.auth === "none") app.log.warn("Authentication is off (loopback only).");
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      // Let running queries finish; then drop sockets that would otherwise hold shutdown open
      // until the headers timeout (e.g. connections opened but never used by a client).
      setTimeout(() => app.server.closeAllConnections(), SHUTDOWN_GRACE_MS).unref();
      void app.close();
    });
  }
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
