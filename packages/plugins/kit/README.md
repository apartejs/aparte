# @aparte/kit

The look of [aparté](https://github.com/apartejs/aparte): its buttons, fields, menus, dialogs, tabs, tooltips
and searchable select, and the chat they dress, in one stylesheet.

```bash
npm install @aparte/kit @aparte/core
```

```ts
import '@aparte/core';
import '@aparte/kit/styles.css';
```

Load this sheet in place of `@aparte/core/styles.css`, not beside it: core's is in it, after the kit's own
rules. That order lets the chat dress a button its own way.

`@aparte/core/styles.css` alone is the chat for an app that has a kit of its own: its buttons and its fields
are then that kit's, or the browser's.

Every colour, size and radius is a CSS variable (`--aparte-primary`, `--aparte-btn-radius`): see
[Theming](https://apartejs.dev/guides/theming/). The classes are on the [kit's pages](https://apartejs.dev/kit/).

## License

MIT
