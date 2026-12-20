import { randomBytes } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import { createHttpProvider, type HttpProvider, routeProviders } from "@tauler/data";
import { fileProvider } from "./files.js";

export interface DataAccess {
  provider: HttpProvider;
  close(): Promise<void>;
}

export interface DataOptions {
  /** URL of a running gateway. */
  gateway?: string | undefined;
  /** Bearer token for that gateway. */
  token?: string | undefined;
  /** Gateway config file: the same gateway runs in this process (needs `@tauler/gateway`). */
  config?: string | undefined;
  /** Folder whose CSV and JSON files are connections too, named `file:<name>`. */
  folder?: string | undefined;
}

/**
 * Databases and APIs are always reached through a gateway, so the CLI and MCP server get the same guarantees
 * as browsers: documents only name configured connections, queries are read-only and limited,
 * and errors are scrubbed of credentials. With `config`, a private gateway listens on an
 * ephemeral loopback port behind a random token for the life of this process. `folder` adds local
 * files, which need neither.
 */
export async function connectData(options: DataOptions): Promise<DataAccess | undefined> {
  if (!options.folder) return connectGateway(options);
  // The config may hold credentials, and every JSON file in the folder can be read as data.
  if (options.config) {
    // Letter case, junctions and network paths give one folder several names, but one identity.
    const [home, data] = await Promise.all(
      [dirname(await realpath(options.config)), options.folder].map((p) =>
        stat(p, { bigint: true }),
      ),
    );
    if (home?.ino === data?.ino && home?.dev === data?.dev)
      throw new Error("Keep the gateway config outside the --data folder: files in it are data.");
  }
  const files = fileProvider(options.folder);
  await files.listConnections(); // a folder that cannot be read fails at startup
  const gateway = await connectGateway(options);
  if (!gateway) return { provider: files, close: async () => {} };
  return {
    provider: {
      ...routeProviders((source) =>
        source?.connectionRef?.startsWith("file:") ? files : gateway.provider,
      ),
      async listConnections(opts) {
        const [local, remote] = await Promise.all([
          files.listConnections(opts),
          gateway.provider.listConnections(opts),
        ]);
        if (!local.ok || !remote.ok) return local.ok ? remote : local;
        return { ok: true, connections: [...local.connections, ...remote.connections] };
      },
    },
    close: gateway.close,
  };
}

async function connectGateway(options: DataOptions): Promise<DataAccess | undefined> {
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
