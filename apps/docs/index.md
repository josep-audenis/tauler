---
# Not formatted by Biome (see biome.json): its Markdown formatter flattens YAML front matter.
layout: home
hero:
  name: Tauler
  text: Dashboards as documents
  tagline: The open-source dashboard framework for humans and AI agents. A portable JSON document, validated undoable commands, data adapters that keep native queries, and React components that render it.
  image:
    src: /logo.svg
    alt: Tauler
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Open the playground
      link: /playground/
      target: _self
features:
  - title: A dashboard is a file
    details: Declarative, versioned, Git-friendly JSON with a JSON Schema. Review it in a pull request, generate it from a script.
  - title: Every change is a command
    details: Validated, atomic, undoable and checked against the revision it was made on. Failures are structured issues a program or an agent can act on.
  - title: Data stays where it lives
    details: Adapters keep native SQL and MongoDB pipelines, filters and aggregations are pushed down to the database, and the gateway keeps credentials on the server.
  - title: Humans and agents share one interface
    details: Tauler Studio, the SDK, the CLI and the MCP server all send the same commands.
---

::: warning Early development
Tauler is v0.1 and unreleased. Packages are not on npm yet and their names are provisional. Run it
from source for now.
:::
