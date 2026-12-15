---
"@tauler/agent": minor
"@tauler/mcp": minor
"@tauler/cli": minor
"@tauler/gateway": minor
---

New `@tauler/agent` (platform-free agent tools: JSON Schemas, checked arguments, permission
policies, audit entries, prompts) and `@tauler/mcp` (the MCP server, `tauler-mcp`, with a
hand-written protocol and no third-party runtime dependencies). `@tauler/cli` uses them and no
longer depends on the MCP SDK or the gateway (`query --config` needs `@tauler/gateway`
installed). `@tauler/gateway` loads the PostgreSQL and MongoDB adapters on demand: they are
optional peers now, install the ones your connections use.
