---
'@aparte/plugin-shiki': patch
---

`setupShikiProvider` now runs shiki on its JavaScript regex engine: your build carries no WebAssembly chunk, and code is coloured on a page whose CSP has no `'wasm-unsafe-eval'`.

The convenience entry was built on `shiki`'s own bundle, whose Oniguruma engine is a WebAssembly module a bundler emits as a chunk of base64 code (622 kB) whatever engine runs. A strict CSP refuses it, and security software can flag it as an obfuscated script and remove it; either way no code block was coloured, with a fallback warning per block. Every pattern of the 235 bundled grammars compiles on the JavaScript engine and colours as Oniguruma does in a runtime with the RegExp `v` flag (Chrome 112, Firefox 116, Safari 17), all 235 compared on one sample, each alone and all in one highlighter; an older one loses the few patterns it cannot express in six grammars, not the block. The engine is asked for ES2024 rather than the ES2025 its own `auto` picks on a current V8, where eight grammars split a token differently once a few dozen other languages have been coloured. A one-import build, unminified, goes from 302 files and 10.8 MB to 301 files and 10.1 MB.

A grammar shiki knows whose file will not load (blocked, not served) now says so once in the console, where it rendered as plain text without a word. A language shiki does not know still renders as plain text, quietly.
