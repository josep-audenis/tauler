import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createHttpProvider, type DatasetProvider } from "@tauler/data";

export interface DataAccess {
  provider: Required<DatasetProvider>;
  close(): Promise<void>;
}

export interface DataOptions {
  /** URL of a running gateway. */
  gateway?: string | undefined;
  /** Bearer token for that gateway. */
  token?: string | undefined;
  /** Gateway config file: the same gateway runs in this process (needs `@tauler/gateway`). */
  config?: string | undefined;
}

/**
 * Data access always goes through a gateway, so the CLI and MCP server get the same guarantees
 * as browsers: documents only name configured connections, queries are read-only and limited,
 * and errors are scrubbed of credentials. With `config`, a private gateway listens on an
 * ephemeral loopback port behind a random token for the life of this process.
 */
export async function connectData(options: DataOptions): Promise<DataAccess | undefined> {
  if (options.gateway) {
    const headers: Record<string, string> = options.token
      ? { authorization: `Bearer ${options.token}` }
      : {};
    return {
      provider: createHttpProvider({ url: options.gateway, headers }),
      close: async () => {},
    };
  }
  if (!options.config) return undefined;
  let gateway: typeof import("@tauler/gateway");
  try {
    gateway = await import("@tauler/gateway");
  } catch (error) {
    if ((error as { code?: string }).code !== "ERR_MODULE_NOT_FOUND") throw error;
    throw new Error(
      "--config runs a gateway in this process and needs @tauler/gateway: npm install @tauler/gateway (plus @tauler/postgres or @tauler/mongodb for databases), or use --gateway <url>.",
    );
  }
  const config = await gateway.loadGatewayConfig(options.config);
  const token = randomBytes(32).toString("hex");
  const app = await gateway.createGateway({
    ...gateway.gatewayOptions(config),
    authorize: gateway.bearerAuth([token]),
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as AddressInfo;
  return {
    provider: createHttpProvider({
      url: `http://127.0.0.1:${port}`,
      headers: { authorization: `Bearer ${token}` },
    }),
    async close() {
      const closing = app.close();
      app.server.closeAllConnections();
      await closing;
    },
  };
}
