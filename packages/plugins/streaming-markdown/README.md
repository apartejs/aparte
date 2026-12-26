# @aparte/plugin-streaming-markdown

Incremental (token-by-token) Markdown rendering for [aparté](https://github.com/apartejs/aparte) via
[`@paulrichez/streaming-markdown`](https://github.com/PaulRichez/streaming-markdown), a maintained fork of
Damian Tarnawski's [`streaming-markdown`](https://github.com/thetarnav/streaming-markdown), which has had no
release since May 2025. It formats a reply on its own, while it streams and once it is done: it parses only
the new text and **appends** DOM nodes per chunk, with no per-token re-parse or `innerHTML` rebuild.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://apartejs.dev/shots/2/streaming-markdown-dark.png"><img src="https://apartejs.dev/shots/2/streaming-markdown.png" alt="A reply written in Markdown, drawn in an aparté chat: a heading, a table, a numbered list and a quote" width="420"></picture>

```bash
npm install @aparte/plugin-streaming-markdown @aparte/core
```

```ts
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';

setupStreamingMarkdownProvider();
```

`@aparte/core` is a **peer dependency**; the parser installs with the plugin. Coming from a version that used
`streaming-markdown`, you can remove it.

A reply renders the same whether it streams or arrives complete: a conversation restored after a reload, a
non-streaming provider's answer. A mark that is never closed, as in `2**31`, `*.ts` or `items[0]`, goes back to
text at the end of its paragraph. You need no other Markdown package. For HTML in a reply, marked's extensions,
reference links or HTML made on a server, [use marked instead](https://apartejs.dev/guides/markdown/#use-marked-instead);
register `@aparte/plugin-marked` beside this plugin and it formats finished and restored messages.

**Maths**: register a maths renderer and formulas are drawn as the reply streams — nothing else to
configure; without one, `$` and `\(` stay text. A display formula opened by `$$` or `\[` on its own
line is drawn as it arrives, any other once its closer has come; the rules are Pandoc's, so
`$5 and $10` stays two prices. See the [maths guide](https://apartejs.dev/guides/math/).

```ts
import 'katex/dist/katex.min.css';
import { setupKatex } from '@aparte/plugin-katex';
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';

setupKatex();
setupStreamingMarkdownProvider();
```

**Security**: the streaming path writes DOM directly, bypassing the one-shot sanitizer, so it enforces
the URL policy live — a streamed `[x](javascript:…)` never produces a clickable `javascript:` link — and
a finished message is passed through core's sanitizer either way.

> ESM-only. Part of the aparté monorepo.
