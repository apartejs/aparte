# @aparte/plugin-marked

Markdown rendering for [aparté](https://github.com/apartejs/aparte) via
[marked](https://marked.js.org). A chat formats Markdown with `@aparte/plugin-streaming-markdown` alone; choose
this plugin for HTML in a reply, marked's extensions, reference links, or HTML made on a server.
[The guide](https://apartejs.dev/guides/markdown/#use-marked-instead) lists what the two read differently.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://apartejs.dev/shots/2/marked-dark.png"><img src="https://apartejs.dev/shots/2/marked.png" alt="A reply written in Markdown, drawn in an aparté chat: a heading, a table, a numbered list and a quote" width="420"></picture>

```bash
npm install @aparte/plugin-marked @aparte/core marked
```

```ts
import { setupMarkedProvider } from '@aparte/plugin-marked';

setupMarkedProvider({ gfm: true, breaks: true }); // options are optional
```

`@aparte/core` and `marked` are **peer dependencies**. This call registers the **one-shot** provider: finished and
restored messages, and a streaming reply from the start at each chunk unless a streaming provider is registered
beside it. To use marked for the stream too, block by block:

## Stream with marked

```ts
import { setupMarkedStreamingProvider } from '@aparte/plugin-marked/streaming';

setupMarkedStreamingProvider(); // replaces setupMarkedProvider(); same options
```

marked formats the reply while it streams and once it is done, so a finished reply looks exactly as
it did at its last chunk. The block being written is completed by Vercel's
[`remend`](https://www.npmjs.com/package/remend) before marked reads it — `**bold` shows bold before
its closing `**`, a link shows as a link from its first character — and drawn again at each chunk;
the blocks above it are not. Every block goes through the config's sanitizer. `remend` is a
dependency of this plugin, imported by the `/streaming` entry only.

> ESM-only. Part of the aparté monorepo.

## Maths

Install `@aparte/plugin-katex` and marked hands it every formula — `$…$`, `$$…$$`, `\(…\)`,
`\[…\]` — instead of reading the TeX as Markdown (`\,` and `a*b*c` mean something else to it). It
turns on by itself when a `math` renderer is registered; `MarkedProviderOptions.math` forces it
either way:

```ts
setupMarkedProvider({ math: false }); // leave dollars as text, whatever is registered
```

A single `$` follows Pandoc's rule, so `$5 and $10` stays text; a formula never crosses a blank
line, code wins over it, and escaped brackets such as `\[1\]` stay brackets. While a reply streams,
a formula is drawn as it arrives.

With maths on, rendering runs on a marked instance of the plugin's own, so an extension you added
to the global `marked` with `marked.use()` does not apply: pass your marked options to
`setupMarkedProvider(options)` instead.
