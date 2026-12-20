# *Security*

Tauler is pre-release; no version is supported for production use yet. Report vulnerabilities
privately through GitHub's "Report a vulnerability" on the
[repository](https://github.com/josep-audenis/tauler/security).

- **Documents are untrusted.** They are parsed strictly and validated; they never contain code.
  Calculated fields use Tauler's own expression evaluator, never `eval`. Text widgets render
  plain text or Markdown built as React elements, never HTML: raw HTML shows as text, links
  must be `http(s)` or `mailto`, and images are not loaded.
- **No credentials in documents.** Sources name a `connectionRef`; the host or the gateway
  resolves it. Credentials never reach browsers or agent tools, and are scrubbed from errors and
  logs.
- **Values are parameters.** Report variables and pushed-down filters reach SQL as parameters and
  MongoDB as plain values, never as query text or operators.
- **The gateway runs only what its operator configured**, read-only, with token authentication
  and a CORS allowlist. Run it with read-only database users, and behind a proxy that rate-limits
  before exposing it beyond a trusted network.
- **Agents get what the operator grants.** The MCP server reaches databases and APIs only through a
  gateway, and files only in the folder given with `--data`;
  `--policy` limits the tools it offers and the command types it accepts, and `--audit-log`
  records every change attempt. Over HTTP it requires a bearer token off loopback and refuses
  browser requests.
