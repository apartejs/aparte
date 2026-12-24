# @aparte/plugin-shiki

Syntax highlighting for [aparté](https://github.com/apartejs/aparte) via [shiki](https://shiki.style).
Registers shiki as the highlight provider, backed by a **single lazily-created highlighter** — grammars
and the theme load on demand and are cached, so you never re-initialise per code block.

<img src="https://apartejs.dev/shots/shiki.png" alt="A TypeScript code block highlighted by Shiki, in an aparté chat" width="420">

```bash
npm install @aparte/plugin-shiki @aparte/core shiki
```

```ts
import { setupShikiProvider } from '@aparte/plugin-shiki';

await setupShikiProvider();
```

Code follows the chat: light in a light theme, dark in a dark one. Pick your own with `theme`, one shiki theme
(`{ theme: 'nord' }`, the same in both) or a pair (`{ theme: { light: 'min-light', dark: 'nord' } }`).

`@aparte/core` and `shiki` are **peer dependencies**. `setupShikiProvider` is async — `await` it once at
startup before rendering highlighted messages.

## Two entry points, because size is a choice

**Loading** is lazy either way: a grammar is fetched the first time that language appears, and an unknown
language degrades to plain text instead of throwing.

**No WebAssembly.** `setupShikiProvider` runs shiki on its JavaScript regex engine, not the Oniguruma
WebAssembly module `shiki`'s own bundle carries: a page whose CSP has no `'wasm-unsafe-eval'` colours code
all the same, and your build holds no WebAssembly chunk for security software to flag. A grammar it knows
that will not load (its file blocked or not served) shows as plain text, and the console says so once.

**Shipping** is not. The import above pulls in shiki's map of *every* known language to a
dynamic import, so your bundler emits one file per grammar — measured on a build that imported nothing
else:

| you import | files emitted | weight |
| --- | --- | --- |
| `@aparte/plugin-shiki` | 301 | 10 MB |
| `@aparte/plugin-shiki/core` (3 grammars) | 1 | 560 kB |

An option listing the languages would not change that — a static import is a static import (measured:
still 301 files). So if what you ship matters, build the highlighter yourself and hand it over:

Those fine-grained entry points live in **separate packages** — add them alongside `shiki`:

```bash
npm install @shikijs/langs @shikijs/themes
```

```ts
import { createHighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import ts from '@shikijs/langs/typescript';
import githubDark from '@shikijs/themes/github-dark';
import { setupShikiProviderFromHighlighter } from '@aparte/plugin-shiki/core';

setupShikiProviderFromHighlighter(
  await createHighlighterCore({
    themes: [githubDark],
    langs: [ts],
    engine: createJavaScriptRegexEngine(),
  }),
);
```

That module imports nothing from `shiki` — the trade is that its grammars are fixed, so a language it
does not carry renders as plain text (no on-demand load to fall back on).

> ESM-only. Part of the aparté monorepo.
