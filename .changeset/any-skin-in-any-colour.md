---
'@aparte/kit': minor
'@aparte/core': minor
---

Give any skin other colours: name a palette with `data-aparte-palette`, or set your own variables.

```ts
import '@aparte/kit/skins/neon.css';
import '@aparte/kit/palettes/nord.css';
```
```html
<html data-aparte-skin="neon" data-aparte-palette="nord">
```

Ten palettes: `catppuccin`, `nord`, `dracula`, `solarized`, `gruvbox`, `tokyo-night`, `rose-pine`, `slate`, `sand` and `forest`, each by day and by night. They go on the look aparté comes with too, on one chat or on any box. A skin of one light gets the other from a palette: `retro-95` by night, `neon` by day.

A skin keeps its corners, lines, shadows and type, and draws all its colours from the public variables: set `--aparte-primary`, the grounds, the text and the border, and its halo, its relief or its hatching follow. The second colour of a skin has a variable, `--aparte-skin-accent`: the Send button of `pebble`, the white tube of `neon`, the cyan of `cyberpunk`, the notes of `retro-95`, the halo of `contrast`. With colours of your own, `--aparte-ink-l` says whether they are light (0.4) or dark (0.85). A question, its words, the message box and code take a colour of their own in every skin.

A toast wears the palette of the chat it speaks for, and charts and diagrams draw again when it changes.
