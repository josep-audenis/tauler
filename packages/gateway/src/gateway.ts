import { createHash, timingSafeEqual } from "node:crypto";
import {
  type DashboardDocument,
  issue,
  parseDashboard,
  pointer,
  type TaulerIssue,
} from "@tauler/core";
import {
  type AnyAdapter,
  createDataEngine,
  csvAdapter,
  jsonAdapter,
  queryJsonSchema,
  restAdapter,
} from "@tauler/data";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";

/** Adapters built into every gateway (no extra packages). */
export const defaultAdapters: readonly AnyAdapter[] = [restAdapter, jsonAdapter, csvAdapter];

/**
 * Database adapters live in their own packages, optional peers of the gateway: install only the
 * ones your connections use.
 */
const DATABASE_ADAPTERS: Record<string, { pkg: string; name: string }> = {
  postgres: { pkg: "@tauler/postgres", name: "postgresAdapter" },
  mongodb: { pkg: "@tauler/mongodb", name: "mongodbAdapter" },
};

/** The built-in adapters plus the database adapters the connections name, loaded on demand. */
export async function loadAdapters(
  connections: Record<string, ConnectionConfig>,
  load: (pkg: string) => Promise<Record<string, unknown>> = (pkg) => import(pkg),
): Promise<AnyAdapter[]> {
  const adapters: AnyAdapter[] = [...defaultAdapters];
  for (const id of new Set(Object.values(connections).map((c) => c.adapter))) {
    const database = DATABASE_ADAPTERS[id];
    if (!database) continue;
    let module: Record<string, unknown>;
    try {
      module = await load(database.pkg);
    } catch (error) {
      if ((error as { code?: string }).code !== "ERR_MODULE_NOT_FOUND") throw error;
      throw new Error(
        `A connection uses the "${id}" adapter, but ${database.pkg} is not installed: npm install ${database.pkg}`,
      );
    }
    adapters.push(module[database.name] as AnyAdapter);
  }
  return adapters;
}

export interface ConnectionConfig {
  /** Adapter id the connection is for; a document's source must use the same one. */
  adapter: string;
  /** Adapter config, credentials included. Never sent to clients or written to logs. */
  config: unknown;
}

export type GatewayAction =
  | { type: "capabilities" }
  | { type: "run"; connectionRef: string; datasetId: string }
  | { type: "describe"; connectionRef: string; sourceId: string };

export interface GatewayOptions {
  /** Named connections; documents refer to them with `source.connectionRef`. */
  connections: Record<string, ConnectionConfig>;
  adapters?: readonly AnyAdapter[];
  /**
   * Decide whether a request may perform an action (per connection for runs and discovery).
   * Without it every request is allowed: only acceptable on a trusted network or behind a proxy
   * that authenticates. See `bearerAuth` for a simple token check.
   */
  authorize?: (request: FastifyRequest, action: GatewayAction) => boolean | Promise<boolean>;
  /** Browser origins allowed to call the gateway ("*" for any). Default: none (same origin only). */
  corsOrigins?: readonly string[];
  maxRows?: number;
  timeoutMs?: number;
  /** Request body limit in bytes. Documents are small; default 1 MiB. */
  bodyLimit?: number;
  logger?: boolean;
}

/** `authorize` that accepts `Authorization: Bearer <token>` for any of `tokens`, in constant time. */
export function bearerAuth(tokens: readonly string[]): NonNullable<GatewayOptions["authorize"]> {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const accepted = tokens.map(digest);
  return (request) => {
    const header = request.headers.authorization ?? "";
    const match = /^Bearer (.+)$/.exec(header);
    if (!match?.[1]) return false;
    const presented = digest(match[1]);
    return accepted.some((token) => timingSafeEqual(token, presented));
  };
}

/** Every credential-looking string in the connection configs, for scrubbing error messages. */
export function secretsOf(connections: Record<string, ConnectionConfig>): string[] {
  const found = new Set<string>();
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      if (value.length >= 4) found.add(value);
      try {
        const url = new URL(value);
        if (url.password) found.add(decodeURIComponent(url.password)).add(url.password);
        if (url.username.length >= 3) found.add(decodeURIComponent(url.username));
      } catch {
        // Not a URL.
      }
    } else if (typeof value === "object" && value !== null) Object.values(value).forEach(visit);
  };
  for (const connection of Object.values(connections)) visit(connection.config);
  // Longest first, so a connection string is replaced whole before its password.
  return [...found].sort((a, b) => b.length - a.length);
}

export function redact<T>(value: T, secrets: readonly string[]): T {
  if (secrets.length === 0) return value;
  let text = JSON.stringify(value);
  for (const secret of secrets) {
    const encoded = JSON.stringify(secret).slice(1, -1);
    text = text.replaceAll(encoded, "[redacted]");
  }
  return JSON.parse(text) as T;
}

const STATUS: Record<string, number> = {
  INVALID_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  UNKNOWN_DATASET: 404,
  UNKNOWN_SOURCE: 404,
  NOT_FOUND: 404,
  QUERY_FAILED: 502,
  QUERY_TIMEOUT: 504,
};
const statusOf = (errors: TaulerIssue[]) => STATUS[errors[0]?.code ?? ""] ?? 422;

const RunBody = z.strictObject({
  document: z.unknown(),
  datasetId: z.string().min(1),
  /** Report variable values; checked against the document's definitions by the engine. */
  variables: z.record(z.string(), z.json()).optional(),
});
const DescribeBody = z.strictObject({ document: z.unknown(), sourceId: z.string().min(1) });

/**
 * Validate a gateway's connections against their adapters before serving anything. Problems
 * mention connection names and config paths, never values.
 */
export function connectionProblems(
  connections: Record<string, ConnectionConfig>,
  adapters: readonly AnyAdapter[],
): string[] {
  const byId = new Map(adapters.map((a) => [a.id, a]));
  return Object.entries(connections).flatMap(([ref, { adapter, config }]) => {
    const found = byId.get(adapter);
    if (!found)
      return [
        `connection "${ref}": unknown adapter "${adapter}" (available: ${[...byId.keys()].join(", ")})`,
      ];
    const checked = found.configSchema["~standard"].validate(config);
    // A schema that has to wait for its answer gives it when the connection is first used.
    if (checked instanceof Promise) return [];
    return (checked.issues ?? []).map((i) => {
      const path = (i.path ?? []).map((p) => String(typeof p === "object" ? p.key : p)).join(".");
      return `connection "${ref}": ${path || "(config)"}: ${i.message}`;
    });
  });
}

/**
 * The gateway: a Fastify app serving the `DatasetProvider` protocol over HTTP. Clients send a
 * dashboard document; the gateway resolves each source's `connectionRef` against its own
 * connection list, so credentials and connection details never leave the server.
 */
export async function createGateway(options: GatewayOptions): Promise<FastifyInstance> {
  const adapters = options.adapters ?? (await loadAdapters(options.connections));
  const problems = connectionProblems(options.connections, adapters);
  if (problems.length > 0)
    throw new Error(`Invalid gateway connections:\n- ${problems.join("\n- ")}`);

  const connections = new Map(Object.entries(options.connections));
  const secrets = secretsOf(options.connections);
  const engine = createDataEngine({
    adapters,
    // Only reached after the source was checked against this connection list (`target` below).
    connections: (ref) => (ref ? connections.get(ref)?.config : undefined),
    ...(options.maxRows ? { maxRows: options.maxRows } : {}),
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
  });
  const authorize = options.authorize ?? (() => true);
  const origins = new Set(options.corsOrigins ?? []);

  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: options.bodyLimit ?? 1024 * 1024,
  });
  app.addHook("onClose", () => engine.dispose());

  const fail = (reply: FastifyReply, errors: TaulerIssue[]) =>
    reply.code(statusOf(errors)).send({ ok: false, errors: redact(errors, secrets) });

  app.addHook("onRequest", async (request, reply) => {
    reply.header("cache-control", "no-store").header("x-content-type-options", "nosniff");
    const origin = request.headers.origin;
    if (origin && (origins.has(origin) || origins.has("*"))) {
      reply
        .header("access-control-allow-origin", origin)
        .header("vary", "Origin")
        .header("access-control-allow-headers", "authorization, content-type")
        .header("access-control-allow-methods", "GET, POST")
        .header("access-control-max-age", "600");
    }
    if (request.method === "OPTIONS") return reply.code(204).send();
  });

  app.setNotFoundHandler((request, reply) =>
    fail(reply, [issue("NOT_FOUND", `No route ${request.method} ${request.url}.`, "")]),
  );
  app.setErrorHandler((error: { statusCode?: number; message: string }, _request, reply) => {
    const status = error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
    const message = status < 500 ? error.message : "Internal gateway error.";
    if (status >= 500) app.log.error(redact({ message: error.message }, secrets));
    return reply.code(status).send({
      ok: false,
      errors: [
        issue(status < 500 ? "INVALID_REQUEST" : "GATEWAY_ERROR", redact(message, secrets), ""),
      ],
    });
  });

  /** Abort the dataset run when the client goes away. */
  const lifetime = (reply: FastifyReply) => {
    const controller = new AbortController();
    reply.raw.on("close", () => {
      if (!reply.raw.writableFinished) controller.abort(new Error("Client disconnected."));
    });
    return controller.signal;
  };

  /** Parse the document, then pin the source to a configured connection of the same adapter. */
  function target(document: unknown, sourceId: string | undefined, datasetId?: string) {
    const parsed = parseDashboard(document);
    if (!parsed.ok)
      return { errors: parsed.errors.map((e) => ({ ...e, path: `/document${e.path}` })) };
    const doc: DashboardDocument = parsed.value;
    if (datasetId !== undefined) {
      const dataset = doc.datasets[datasetId];
      if (!dataset)
        return {
          errors: [
            issue(
              "UNKNOWN_DATASET",
              `Dataset "${datasetId}" does not exist.`,
              pointer("datasets", datasetId),
            ),
          ],
        };
      sourceId = dataset.source;
    }
    const source = sourceId === undefined ? undefined : doc.sources[sourceId];
    if (!source || sourceId === undefined)
      return {
        errors: [
          issue(
            "UNKNOWN_SOURCE",
            `Source "${sourceId}" does not exist.`,
            pointer("sources", sourceId ?? ""),
          ),
        ],
      };
    const path = pointer("sources", sourceId);
    const ref = source.connectionRef;
    const connection = ref === undefined ? undefined : connections.get(ref);
    if (!connection || ref === undefined) {
      return {
        errors: [
          issue(
            "UNKNOWN_CONNECTION",
            `This gateway has no connection "${ref ?? ""}".`,
            `${path}/connectionRef`,
            {
              availableConnections: [...connections.keys()],
            },
          ),
        ],
      };
    }
    if (connection.adapter !== source.adapter) {
      return {
        errors: [
          issue(
            "CONNECTION_ADAPTER_MISMATCH",
            `Connection "${ref}" is for adapter "${connection.adapter}", not "${source.adapter}".`,
            `${path}/adapter`,
            {
              expectedAdapter: connection.adapter,
            },
          ),
        ],
      };
    }
    return { doc, sourceId, ref };
  }

  async function allowed(request: FastifyRequest, reply: FastifyReply, action: GatewayAction) {
    if (await authorize(request, action)) return true;
    const anonymous = !request.headers.authorization;
    await fail(reply, [
      anonymous
        ? issue("UNAUTHORIZED", "Authentication required.", "")
        : issue("FORBIDDEN", "Not allowed for this connection.", ""),
    ]);
    return false;
  }

  app.get("/v1/health", async () => ({ ok: true }));

  app.get("/v1/capabilities", async (request, reply) => {
    if (!(await allowed(request, reply, { type: "capabilities" }))) return reply;
    return {
      ok: true,
      adapters: adapters.map((a) => ({
        id: a.id,
        displayName: a.displayName,
        capabilities: a.capabilities,
        querySchema: queryJsonSchema(a),
        queryGuide: a.queryGuide,
      })),
      connections: [...connections].map(([ref, c]) => ({ ref, adapter: c.adapter })),
    };
  });

  app.post("/v1/datasets/run", async (request, reply) => {
    const body = RunBody.safeParse(request.body);
    if (!body.success)
      return fail(reply, [issue("INVALID_REQUEST", "Expected { document, datasetId }.", "")]);
    const found = target(body.data.document, undefined, body.data.datasetId);
    if ("errors" in found) return fail(reply, found.errors as TaulerIssue[]);
    const action = {
      type: "run",
      connectionRef: found.ref,
      datasetId: body.data.datasetId,
    } as const;
    if (!(await allowed(request, reply, action))) return reply;
    const result = await engine.runDataset(found.doc, body.data.datasetId, {
      signal: lifetime(reply),
      ...(body.data.variables ? { variables: body.data.variables } : {}),
    });
    return result.ok ? result : fail(reply, result.errors);
  });

  app.post("/v1/sources/describe", async (request, reply) => {
    const body = DescribeBody.safeParse(request.body);
    if (!body.success)
      return fail(reply, [issue("INVALID_REQUEST", "Expected { document, sourceId }.", "")]);
    const found = target(body.data.document, body.data.sourceId);
    if ("errors" in found) return fail(reply, found.errors as TaulerIssue[]);
    const action = {
      type: "describe",
      connectionRef: found.ref,
      sourceId: found.sourceId,
    } as const;
    if (!(await allowed(request, reply, action))) return reply;
    const result = await engine.describeSource(found.doc, found.sourceId, {
      signal: lifetime(reply),
    });
    return result.ok ? result : fail(reply, result.errors);
  });

  return app;
}
