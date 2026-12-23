---
'@aparte/plugin-shiki': minor
---

With a light and dark pair of themes, highlighted code now sits on `--aparte-code-bg`, the chat's own code background, instead of the Shiki theme's.

- Setting `--aparte-code-bg` had no effect on highlighted code. It now has.
- If you do not set it, code moves from the theme's background (white, for `github-light`) to the chat's surface. To keep the old one, set `--aparte-code-bg` to it.
- A pair that is not light in light and dark in dark keeps its theme's background, since its colours are made for it: code kept dark in a light chat does not change. Neither does a single theme.
- A highlighter of your own passed to `setupShikiProviderFromHighlighter()` keeps its theme's background too, unless it has Shiki's `getTheme()`.
