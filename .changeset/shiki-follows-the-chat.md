---
'@aparte/plugin-shiki': minor
---

`setupShikiProvider()` with no `theme` colours code light in a light chat and dark in a dark one. To keep the earlier look, pass `{ theme: 'github-dark' }`.

The default was one dark theme, so a light chat had a dark slab for each block, with comments under 4.5:1. It is now shiki's `github-light-high-contrast` and `github-dark-default`, on the chat's own `--aparte-code-bg`. In a shadow root of your own, pass one theme: a pair's colours are read by a sheet the plugin puts in the document's head, which does not reach inside. The `/core` entry is unchanged: its highlighter is yours, and may not carry these themes.
