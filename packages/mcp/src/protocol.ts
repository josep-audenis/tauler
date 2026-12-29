/**
 * The Model Context Protocol, as much of it as this server needs: JSON-RPC 2.0 with
 * `initialize`, `ping`, tools, resources and prompts. Written here rather than taken from the
 * SDK (ADR-0013, after foli's ADR-0009); the SDK's client checks it in the tests.
 */
import { type AgentSession, type CallContext, SCHEMAS } from "@tauler/agent";

/** Protocol versions answered, newest first. A client asking for another gets the newest. */
export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;

export interface ServerInfo {
  name: string;
  version: string;
  instructions?: string;
}

type Id = string | number;
type Response =
  | { jsonrpc: "2.0"; id: Id; result: unknown }
  | { jsonrpc: "2.0"; id?: Id; error: { code: number; message: string } };

export const ERRORS = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  resourceNotFound: -32002,
} as const;

/** An error for a message that had no usable id (MCP does not allow `"id": null`). */
export const errorResponse = (code: number, message: string, id?: Id): Response =>
  id === undefined
    ? { jsonrpc: "2.0", error: { code, message } }
    : { jsonrpc: "2.0", id, error: { code, message } };

class ProtocolError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is Id =>
  typeof v === "string" || (typeof v === "number" && Number.isInteger(v));

const DOCUMENT_URI = "tauler://document";
const json = (uri: string, value: unknown) => ({
  contents: [{ uri, mimeType: "application/json", text: JSON.stringify(value) }],
});

/**
 * Handle one parsed JSON-RPC message; resolves to the response, or undefined for
 * notifications and responses. Never rejects.
 */
export function createMcpHandler(session: AgentSession, info: ServerInfo) {
  const tools = new Map(session.tools.map((t) => [t.name, t]));
  const prompts = new Map(session.prompts.map((p) => [p.name, p]));
  const resources = [
    ...(tools.has("get_document")
      ? [
          {
            uri: DOCUMENT_URI,
            name: "document",
            title: "Dashboard document",
            description: "The current dashboard JSON document.",
            mimeType: "application/json",
          },
        ]
      : []),
    ...Object.keys(SCHEMAS).map((name) => ({
      uri: `tauler://schema/${name}`,
      name: `schema-${name}`,
      title: `JSON Schema: ${name}`,
      description: `The same as \`tauler schema ${name}\`.`,
      mimeType: "application/json",
    })),
  ];

  const methods: Record<
    string,
    (params: Record<string, unknown>, context: CallContext) => Promise<unknown> | unknown
  > = {
    initialize: (params) => {
      const asked = params.protocolVersion;
      const version = PROTOCOL_VERSIONS.find((v) => v === asked) ?? PROTOCOL_VERSIONS[0];
      return {
        protocolVersion: version,
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: info.name, version: info.version },
        ...(info.instructions ? { instructions: info.instructions } : {}),
      };
    },
    ping: () => ({}),
    "tools/list": () => ({
      tools: session.tools.map(({ name, title, description, inputSchema, annotations }) => ({
        name,
        title,
        description,
        inputSchema,
        annotations,
      })),
    }),
    "tools/call": async (params, context) => {
      const tool = typeof params.name === "string" ? tools.get(params.name) : undefined;
      if (!tool)
        throw new ProtocolError(ERRORS.invalidParams, `Unknown tool: ${String(params.name)}`);
      const answer = await tool.call(params.arguments ?? {}, context);
      return {
        content: [
          { type: "text", text: JSON.stringify(answer.value) },
          ...(answer.image ? [{ type: "image", ...answer.image }] : []),
        ],
        ...(answer.ok ? {} : { isError: true }),
      };
    },
    "resources/list": () => ({ resources }),
    "resources/templates/list": () => ({ resourceTemplates: [] }),
    "resources/read": async (params) => {
      const uri = params.uri;
      if (uri === DOCUMENT_URI && tools.has("get_document"))
        return json(uri, await session.read((d) => d.document));
      const schema =
        typeof uri === "string" && uri.startsWith("tauler://schema/")
          ? SCHEMAS[uri.slice("tauler://schema/".length)]
          : undefined;
      if (!schema || typeof uri !== "string")
        throw new ProtocolError(ERRORS.resourceNotFound, `Resource not found: ${String(uri)}`);
      return json(uri, schema());
    },
    "prompts/list": () => ({
      prompts: session.prompts.map(({ name, title, description, arguments: args }) => ({
        name,
        title,
        description,
        arguments: args,
      })),
    }),
    "prompts/get": (params) => {
      const prompt = typeof params.name === "string" ? prompts.get(params.name) : undefined;
      if (!prompt)
        throw new ProtocolError(ERRORS.invalidParams, `Unknown prompt: ${String(params.name)}`);
      const given = isRecord(params.arguments) ? params.arguments : {};
      const args: Record<string, string> = {};
      for (const arg of prompt.arguments) {
        const value = given[arg.name];
        if (typeof value === "string" && value !== "") args[arg.name] = value;
        else if (arg.required)
          throw new ProtocolError(ERRORS.invalidParams, `Missing prompt argument: ${arg.name}`);
      }
      return {
        description: prompt.description,
        messages: [{ role: "user", content: { type: "text", text: prompt.text(args) } }],
      };
    },
  };

  return async (message: unknown, context: CallContext = {}): Promise<Response | undefined> => {
    // Batches were removed from MCP in 2025-06-18; no client sends them.
    if (!isRecord(message) || message.jsonrpc !== "2.0")
      return errorResponse(ERRORS.invalidRequest, "Not a JSON-RPC 2.0 message.");
    const { id, method } = message;
    if (typeof method !== "string") return undefined; // a response from the client: ignored
    if (id === undefined) return undefined; // a notification: nothing to answer
    if (!isId(id)) return errorResponse(ERRORS.invalidRequest, "Invalid id.");
    const handler = Object.hasOwn(methods, method) ? methods[method] : undefined;
    if (!handler) return errorResponse(ERRORS.methodNotFound, `Method not found: ${method}`, id);
    const params = message.params === undefined ? {} : message.params;
    if (!isRecord(params))
      return errorResponse(ERRORS.invalidParams, "params must be an object.", id);
    try {
      return { jsonrpc: "2.0", id, result: await handler(params, context) };
    } catch (error) {
      return error instanceof ProtocolError
        ? errorResponse(error.code, error.message, id)
        : errorResponse(ERRORS.internal, (error as Error).message ?? "Internal error.", id);
    }
  };
}

export type McpHandler = ReturnType<typeof createMcpHandler>;
