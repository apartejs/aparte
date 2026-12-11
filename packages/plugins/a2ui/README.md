# @aparte/plugin-a2ui

[A2UI](https://a2ui.org) for [aparté](https://github.com/apartejs/aparte): an interface the model composes —
A2UI v1.0 messages in a ```` ```a2ui ```` block of a reply — read into surfaces that **your app draws**, with
their data model and their actions.

```bash
npm install @aparte/plugin-a2ui @aparte/core
```

No catalog ships here: what a Text, a Button or a TextField looks like is your app's. The package does the part
of A2UI that is the spec's — the messages, the components by id, the data model and its bindings, templates
over a list, the action message a button sends — and hands each surface to your `render`.

## Draw the blocks

`setupA2ui({ render, onAction?, config? })` (`SetupA2uiOptions`) draws every ```` ```a2ui ```` block in a reply. It returns the
function that stops it.

```ts
import { setupA2ui, type A2uiComponent, type A2uiRenderContext } from '@aparte/plugin-a2ui';

declare function drawComponent(component: A2uiComponent, scope: string, ctx: A2uiRenderContext): HTMLElement;   // your app's
declare function sendToTheAgent(message: unknown, from: HTMLElement): void;   // your app's

setupA2ui({
  render: (surface, ctx) => drawComponent(surface.components.get('root')!, '', ctx),
  onAction: (message, { element }) => sendToTheAgent(message, element),
});
```

`render(surface, ctx)` returns an element or markup (put in the page as it is: escape what comes from the
surface). Its `ctx` (`A2uiRenderContext`):

- `value(value, scope?)` — what a property says: a literal, or a binding read against the data model;
- `write(binding, value, scope?)` — what the person typed, written into the data model through the field's
  binding;
- `children(component, scope?)` — the components inside, each with its scope (`A2uiChild`);
- `act(component, scope?)` — press a button: present only when you gave `onAction`, so a button that would do
  nothing is drawn as one (disabled).

`onAction(message, { surface, element })` receives the spec's action message (`A2uiActionMessage`): the
button's event name, the surface, the component, an ISO timestamp, its context read now, and its
`userMessage`. Send it to your agent however your app talks to it; `element` is the block's, for the chat it
is in. While a block arrives, a quiet box holds its place; a block with nothing to draw, or a render that
throws, shows its source.

## The surface model, without a page

The functions underneath work without a DOM, for a tool renderer of your own or a server:

- `readA2uiMessages(source)` — the messages in a text: one per line (JSONL), a JSON array, or one object. A
  line that does not parse, and a message whose version is not `A2UI_VERSION` (`"1.0"`), are skipped.
- `applyA2uiMessages(messages, surfaces?)` — the surfaces they build (`A2uiSurface`, components as
  `A2uiComponent`): `createSurface`, `updateComponents`, `updateDataModel` (upsert, `null` deletes),
  `deleteSurface`. Typed as `A2uiMessage`. A message whose shape is wrong is skipped. A path is read as data: it never
  reaches the page's objects (`__proto__`, `prototype` and `constructor` lead nowhere), and a list grows by one item
  at most.
- `resolveA2uiValue(surface, value, scope?)`, `writeA2uiValue(surface, binding, value, scope?)`,
  `a2uiChildren(surface, component, scope?)` — what `ctx` calls.

`A2UI_BASIC_CATALOG` is the basic catalog's id, the one a surface that names none is drawn from.

## Not here, and why

Only ```` ```a2ui ```` blocks are read, each on its own: a surface a later reply updates, A2UI in a tool's
result, the AG-UI binding and the messages a renderer sends besides actions (errors, the data model) have no
producer in this repository yet. A catalog's functions (`{ "@call": … }`) resolve to `undefined`, except
`@index`.

Documentation: [apartejs.dev/guides/a2ui](https://apartejs.dev/guides/a2ui/).

## License

MIT
