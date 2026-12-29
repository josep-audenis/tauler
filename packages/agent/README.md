# @tauler/agent

Agent tools for [Tauler](https://github.com/josep-audenis/tauler): a session over a dashboard
whose tools an LLM calls to inspect it, look at its data and change it through the same validated
commands as the editor (atomic, revision-checked, undoable). Tool definitions come with JSON
Schemas and checked arguments; a permission policy limits the tools offered and the command types
accepted; every change attempt becomes an audit entry. No DOM and no Node built-ins: use it from
an MCP server ([`@tauler/mcp`](../mcp/README.md)), an in-app assistant or a worker.

```ts
import { openDashboard } from "@tauler/core";
import { openAgentSession } from "@tauler/agent";

const session = openAgentSession(dashboard, {
  policy: { commands: { allow: ["widget.*", "layout.*"] } },
  save: async (doc) => store(doc),
  audit: (entry) => log(entry),
  provider, // data tools, with a DatasetProvider
  picture: await createPictures({ browser }), // view_dashboard, with @tauler/picture
});
const system = session.instructions; // how to work with the tools, for the system prompt
for (const tool of session.tools) register(tool.name, tool.description, tool.inputSchema);
const answer = await session.tools.find((t) => t.name === "inspect_document")!.call({});
// answer.value is JSON for the model; a picture comes in answer.image, as base64
```

See the [repository](https://github.com/josep-audenis/tauler) and
[ADR-0013](https://github.com/josep-audenis/tauler/blob/main/docs/adr/0013-agent-and-mcp-packages.md).
MIT licence.
