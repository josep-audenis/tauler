# @tauler/mcp

MCP server for [Tauler](https://github.com/josep-audenis/tauler): the model of an MCP client
(Claude Code, Claude Desktop, an editor's assistant) inspects a dashboard document, previews its
data through a gateway and changes it through the same validated commands as the editor
(atomic, revision-checked, undoable). Over stdio or Streamable HTTP, with permission policies and
an audit log. Its tools come from [`@tauler/agent`](../agent/README.md); its runtime dependencies
are Tauler's own packages only. Node ≥ 20.19.

```sh
claude mcp add tauler -- npx -y @tauler/mcp dashboard.json --create --data ./data
npx @tauler/mcp --help
```

Data access: `--data <folder>` (its CSV and JSON files; needs nothing else), `--gateway <url>` (a running gateway, token in `TAULER_GATEWAY_TOKEN`), or
`--config gateway.json` to run one in this process, which needs `@tauler/gateway` (and
`@tauler/postgres` / `@tauler/mongodb` for databases) installed next to it.

`--browser <path>` lets the agent see the dashboard: a Chrome, Edge or Chromium on the machine draws it.
Needs [`@tauler/picture`](../picture/README.md) installed next to it.

See the [agents guide](https://tauler.josepaudenis.com/guide/agents),
[ADR-0012](https://github.com/josep-audenis/tauler/blob/main/docs/adr/0012-agent-interfaces.md) and
[ADR-0013](https://github.com/josep-audenis/tauler/blob/main/docs/adr/0013-agent-and-mcp-packages.md).
MIT licence.
