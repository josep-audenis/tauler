# ADR-0015: A picture of the dashboard for agents, drawn by an installed browser

Status: Accepted (2026-12-29)

## Context

An agent can build a dashboard and check its data, but not see it ([ADR-0014](0014-agent-parity.md)).
Overlapping labels, a legend that eats the chart or a table too narrow to read go unnoticed.

A picture has to become a PNG on the server: MCP clients take images as base64 with a MIME type,
and the models behind them do not read SVG as an image. Two ways were compared.

|                  | A. ECharts to SVG, then a rasterizer                                                                              | B. An installed Chrome or Edge, headless |
| ---------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Shows            | 19 of 25 visuals; tables, matrices, KPIs, slicers, text and timelines are HTML                                    | Everything the viewer shows, in its grid |
| Text widths      | ECharts guesses them without a browser: within 1% in Arial, 9% off with one accented letter, up to 16% in Georgia | Measured                                 |
| New npm packages | One native or WebAssembly rasterizer (MPL-2.0)                                                                    | None                                     |
| Needs            | Nothing else                                                                                                      | A Chromium browser on the machine        |

B was tried on the sample dashboard, with the viewer and its data in one HTML file and a content
security policy that blocks every request. At 1200 pixels wide a page took 1.3 to 2.2 seconds on one
Windows machine, gave a PNG of 65 to 224 kB and left no process behind.

## Decision

Take B. A picture that leaves out tables and KPIs would mislead an agent about the layout, which is
what it needs to see.

- **Tool `view_dashboard`** `{ page?, widget?, variables?, theme? }`: one page, or one widget at the
  size it has on its page. 1200 pixels wide, as tall as its rows. Read-only.
- **`@tauler/agent`** stays platform-free. The host passes `picture(request)`; without it, or without
  a data provider, the tool is not offered. `ToolAnswer` gains an optional
  `image: { data, mimeType }`, which `@tauler/mcp` sends as MCP image content next to the text.
- **`@tauler/picture`** (new, Node only, optional peer of `@tauler/mcp`, loaded on demand) holds the
  viewer built into one page, and starts the browser. The CLI and MCP packages keep one third-party
  package.
- **`--browser <path>`** turns it on. Starting a program is the operator's choice, so nothing is
  searched for or downloaded.
- **Data is read in the server**, through the same provider as `preview_dataset`, and written into the
  page. The browser gets no credentials, gateway address or token. A dataset that fails is passed on
  as failed, so the picture shows what a viewer would see.
- **Which datasets to run** is decided inside the `useDatasets` hook today, and a slicer may need a
  second run without its own filter. That part moves to `@tauler/core` as a function both use.

## Safety

- The document is untrusted, so the page keeps the content security policy above, document and data
  reach it as a JSON string that it parses, and the browser's sandbox stays on. As root in a container
  Chrome refuses to start with it; the tool then reports that instead of turning it off.
- The page, the data and the PNG pass through two pipes of the browser's process (the DevTools
  protocol): no file holds them and no port is opened. The browser resolves no address and starts
  without the server's environment variables, except those it needs, such as `PATH`.
- The browser's profile is a temporary folder of its own, removed after every call, failed ones
  included. The user's profile is never opened.
- The browser is killed after 30 seconds. Calls are queued as they are now, so one runs at a time.
- A policy that denies `preview_dataset` denies `view_dashboard`: a picture shows the same values.

## Consequences

- The page is 1.5 MB (0.5 MB compressed), React and ECharts included. A security fix in either
  needs a release of `@tauler/picture`.
- Machines without Chrome, Edge or Chromium get no pictures. Firefox and Safari are not supported.
- Numbers and dates are in the server's language; a viewer in another language sees other formats.
- Fonts are the server's. A font only the host app loads is replaced by the next in the list.
- Widgets with custom renderers cannot be drawn: they show as an unknown type.
- A picture stops at 8,000 pixels of height, the most Claude accepts, and the answer says it was cut.
- Claude reads an image of 1200 by 1000 pixels at full size on every model; taller pages are scaled
  down, and `widget` gives the detail back.

Reverse this (take A, for charts only) if agents mostly run where no browser can be installed.

## Work, in order

1. Move the dataset runs to `@tauler/core`, with tests; the hook uses them.
2. `@tauler/picture`: the page, the browser, clean-up and timeout. Tested with Chrome in CI.
3. The tool, the policy rule, image content in MCP, `--browser`, and the agent guide.

Left out: PDF or image export for people, comparing pictures, Playwright as a dependency, and
keeping a browser open between calls (worth it if 2 seconds a picture proves too slow).
