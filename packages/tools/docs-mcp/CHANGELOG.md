# @aparte/docs-mcp

## 1.22.1

## 1.22.0

## 1.21.1

## 1.21.0

## 1.20.0

## 1.19.0

## 1.18.0

## 1.17.2

## 1.17.1

## 1.17.0

## 1.16.0

## 1.15.1

## 1.15.0

## 1.14.0

## 1.13.1

## 1.13.0

## 1.12.2

## 1.12.1

## 1.12.0

## 1.11.0

## 1.10.1

## 1.10.0

## 1.9.0

## 1.8.0

## 1.7.0

## 1.6.0

## 1.5.0

## 1.4.0

## 1.3.0

## 1.2.0

## 1.1.2

## 1.1.1

## 1.1.0

### Patch Changes

- 51adc92: `@aparte/docs-mcp` declares its name for the official MCP registry.

## 1.0.2

## 1.0.1

## 1.0.0

## 0.32.1

## 0.32.0

## 0.31.0

## 0.30.1

## 0.30.0

## 0.29.4

## 0.29.3

## 0.29.2

## 0.29.1

## 0.29.0

## 0.28.3

## 0.28.2

### Patch Changes

- 2d108c1: The npm page of each of these packages now links to its docs page; nine of them pointed at `/plugins/…` addresses that only redirect since the docs moved, and `docs-mcp` pointed at the site's home.

## 0.28.1

## 0.28.0

## 0.27.4

## 0.27.3

## 0.27.2

## 0.27.1

## 0.27.0

## 0.26.0

## 0.25.0

## 0.24.0

## 0.23.0

## 0.22.0

## 0.21.0

## 0.20.0

## 0.19.3

## 0.19.2

## 0.19.1

## 0.19.0

## 0.18.0

## 0.17.3

## 0.17.2

## 0.17.1

## 0.17.0

## 0.16.11

## 0.16.10

## 0.16.9

## 0.16.8

## 0.16.7

### Patch Changes

- 9df0877: Every package names its documentation page (`homepage`) — nothing in the code changes.

  npm shows the link first on each package page; none of the twenty had one. Each now
  points at its own docs page, verified live before it was written.

## 0.16.6

## 0.16.5

## 0.16.4

## 0.16.3

## 0.16.2

## 0.16.1

## 0.16.0

### Minor Changes

- 3dbf25b: Every documentation page is fetched from your `baseUrl` / `APARTE_DOCS_URL`: only the path of a URL the index prints is used, so pointing the server at a local build reads the local build, and an index entry naming another host cannot redirect the fetch.

  `llms.txt` lists one URL per topic set, and those URLs are absolute and point at the production site — even in a docs build served on localhost, because that is what the generator writes. The server fetched them verbatim, so `APARTE_DOCS_URL=http://localhost:4321` read the index locally and then read every page from production: an offline or staging setup silently served the live docs, and a change you were checking never appeared.

  The same verbatim fetch made the index a way to choose what the machine running the agent requests. An index entry naming another host — a cloud metadata address, an intranet name, a port on localhost — was fetched from there.

  A set URL now contributes its path (and query) only; the origin is always `baseUrl` / `APARTE_DOCS_URL`, and anything that does not resolve to `http`/`https` is refused with an error rather than fetched. `DocsSet.url` still carries the URL the index printed.

- 6015096: New package: `@aparte/docs-mcp`, the aparté documentation as an MCP server. `npx @aparte/docs-mcp` gives a coding agent four tools — `list_sets`, `search_docs`, `get_page`, `get_set` — over the text the docs site publishes for models (`apartejs.dev/llms.txt` and its per-topic files), so the answer is always the docs of the version that ships. `createDocsMcpServer({ baseUrl })` embeds it; `APARTE_DOCS_URL` points the CLI at a local docs build.

  Two consumers' assistants could not find what the docs already had — the approval elicitation, the UI kit of classes, `systemPrompt: false` — and one rebuilt a modal it already had. A model that reads a site cold misses; a model that can ask finds.

### Patch Changes

- 4123389: `APARTE_DOCS_URL=""` — exported but empty — falls back to the public docs site, and the version the MCP handshake reports is read from the package's own manifest.

  The base URL is read with `||`, not `??`: an env var exported but empty is unset, and so is a pasted value that is only whitespace.

  The handshake version is read from `package.json` at startup rather than written as a literal in the source: changesets bumps the manifest and nothing else, so a literal would report a version npm never served.
