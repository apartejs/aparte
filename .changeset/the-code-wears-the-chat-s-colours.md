---
'@aparte/plugin-shiki': major
---

`setupShikiProvider()` with no theme now colours code in the chat's own colours, light and dark. To keep what you had, pass `setupShikiProvider({ theme: 'github-dark' })`.

Each colour is a variable (`--aparte-code-token-keyword`, `-string`, `-comment`…), so your theme can set it. `aparteCodeTheme`, from both entries, is the same theme for a highlighter you build: give it to `createHighlighterCore` and register it with `{ theme: 'aparte' }`. The `/core` entry keeps its default.
