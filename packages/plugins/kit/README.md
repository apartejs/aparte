# @aparte/kit

The look of [aparté](https://github.com/apartejs/aparte): its buttons, fields, menus, dialogs, tabs, tooltips
and searchable list, given to the chat by one call, and drawn by one stylesheet.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://apartejs.dev/shots/2/kit-dark.png"><img src="https://apartejs.dev/shots/2/kit.png" alt="An aparté chat in its own look, asking before it books a table" width="320"></picture>

```bash
npm install @aparte/kit @aparte/core
```

```ts
import '@aparte/core';
import '@aparte/kit/styles.css';
import { setupAparteKit } from '@aparte/kit';

setupAparteKit();
```

`setupAparteKit(config)` gives the look to one chat, by its settings, and what it returns takes it back. It also
defines `<aparte-select>` and `<aparte-progress-spinner>`. On a server it does nothing.

Load this sheet in place of `@aparte/core/styles.css`, not beside it: core's is in it, after the kit's own
rules. That order lets the chat dress a button its own way.

`@aparte/core/styles.css` alone is the chat for an app that has a kit of its own: its buttons and its fields
are then that kit's, or the browser's.

Every colour, size and radius is a CSS variable (`--aparte-primary`, `--aparte-btn-radius`): see
[Theming](https://apartejs.dev/guides/theming/). The classes are on the [kit's pages](https://apartejs.dev/kit/).

## Skins

A finished design, in one more stylesheet and one attribute:

```ts
import '@aparte/kit/skins/pebble.css';
```

```html
<html data-aparte-skin="pebble">
```

`quiet`, `pebble`, `review`, `contrast`, `bubbles`, `terminal`, `glass`, `brutal`, `retro-95`, `neon`, `cyberpunk`, and
`classic`, the look of the 1.x. On the page, on one chat or on any box: see [Skins](https://apartejs.dev/guides/skins/).

Any of them in other colours, by day and by night:

```ts
import '@aparte/kit/palettes/nord.css';
```

```html
<html data-aparte-skin="pebble" data-aparte-palette="nord">
```

`catppuccin`, `nord`, `dracula`, `solarized`, `gruvbox`, `tokyo-night`, `rose-pine`, `slate`, `sand` and `forest`.

## License

MIT
