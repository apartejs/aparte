---
'@aparte/plugin-shiki': patch
---

`setupShikiProvider` now runs shiki on its JavaScript regex engine: your build carries no WebAssembly chunk, and code is coloured on a page whose CSP has no `'wasm-unsafe-eval'`.

The convenience entry was built on `shiki`'s own bundle, whose Oniguruma engine is a WebAssembly module a bundler emits as a chunk of base64 code (608 kB) whatever engine runs. A strict CSP refuses it, and security software can flag it as an obfuscated script and remove it; either way no code block was coloured, with a fallback warning per block. Every pattern of the 235 bundled grammars compiles on the JavaScript engine and colours as Oniguruma does in a runtime with the RegExp `v` flag (Chrome 112, Firefox 116, Safari 17); an older one loses the few patterns it cannot express in a handful of grammars, not the block. A one-import build goes from 302 files and 9.2 MB to 301 files and 8.6 MB.

A grammar shiki knows whose file will not load (blocked, not served) now says so once in the console, where it rendered as plain text without a word. A language shiki does not know still renders as plain text, quietly.
