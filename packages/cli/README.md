# @tauler/cli

The `tauler` command line for [Tauler](https://github.com/josep-audenis/tauler): validate, inspect and change dashboard documents
through validated commands, print JSON Schemas, and preview datasets through a gateway. Also an
MCP server (`tauler mcp`, the same as [`@tauler/mcp`](../mcp/README.md)) so AI agents can do the
same. `query --config` runs a gateway in-process and needs `@tauler/gateway` installed;
`--gateway <url>` needs nothing more. Node ≥ 20.19.

```sh
npm install -g @tauler/cli
tauler --help
```

See the [repository](https://github.com/josep-audenis/tauler) , [ADR-0010](https://github.com/josep-audenis/tauler/blob/main/docs/adr/0010-cli-and-mcp.md), [ADR-0013](https://github.com/josep-audenis/tauler/blob/main/docs/adr/0013-agent-and-mcp-packages.md) and [ADR-0012](https://github.com/josep-audenis/tauler/blob/main/docs/adr/0012-agent-interfaces.md). MIT licence.
