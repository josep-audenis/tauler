---
"@tauler/picture": minor
"@tauler/agent": minor
"@tauler/mcp": minor
"@tauler/cli": minor
"@tauler/core": minor
"@tauler/react": patch
---

Agents can see the dashboard. `view_dashboard` returns a picture of a page, or of one visual at the size it has there,
as a viewer sees it, filtered and in either theme if asked.

- Turn it on in the MCP server with `--browser <path>` of an installed Chrome, Edge or Chromium, next to the new
  package **`@tauler/picture`**. Nothing is searched for or downloaded.
- In an assistant of your own, pass `picture` to `openAgentSession`, and show the model the `image` of a tool's answer.
- Denying `preview_dataset` in a policy denies it too.

`datasetRuns`, `widgetDataKey` and `currentVariables` are now in `@tauler/core`, for hosts that run a report's data
themselves; `@tauler/react` still exports the last two.
