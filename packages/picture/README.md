# @tauler/picture

Pictures of [Tauler](https://github.com/josep-audenis/tauler) dashboards, so that an AI agent can
see what it built: a page, or one of its visuals, as a PNG. A Chrome, Edge or Chromium that is
already on the machine draws them; nothing is searched for or downloaded. No third-party runtime
dependencies. Node ≥ 20.19.

With the MCP server ([`@tauler/mcp`](../mcp/README.md)), install both and name the browser:

```sh
npm install @tauler/mcp @tauler/picture
npx tauler-mcp dashboard.json --data ./data --browser /usr/bin/google-chrome
```

In an assistant of your own, it is the `picture` of an agent session
([`@tauler/agent`](../agent/README.md)):

```ts
import { openAgentSession } from "@tauler/agent";
import { createPictures } from "@tauler/picture";

const session = openAgentSession(dashboard, {
  provider,
  picture: await createPictures({ browser: "/usr/bin/google-chrome" }),
});
```

- **The browser gets data, never access:** the data is read by your provider and handed over. The page
  may load nothing, and the browser starts without network names, the server's environment variables or
  your profile. It is stopped, and its temporary folder removed, after every picture.
- **The browser's sandbox stays on.** Chrome refuses to start as root with it, as in many
  containers: run the server as another user.
- Fonts are the machine's. Widgets with renderers of your own show as an unknown type.

`dist/page.html` holds the viewer with React and ECharts; their licences are in
`dist/THIRD_PARTY_LICENSES.md`. See
[ADR-0015](https://github.com/josep-audenis/tauler/blob/main/docs/adr/0015-dashboard-picture.md).
MIT licence.
