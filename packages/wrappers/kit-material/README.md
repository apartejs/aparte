# @aparte/kit-material

The chat of [aparté](https://github.com/apartejs/aparte), drawn with your Angular Material: its buttons, menus,
dialogs, fields, lists and tabs are Material's, in the theme and the light of your app.

For an app that **already has** Angular Material, 21 or 22. Without it, aparté's own look,
[`@aparte/kit`](https://www.npmjs.com/package/@aparte/kit), is one stylesheet and one line, and brings no library.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://apartejs.dev/shots/2/kit-material-dark.png"><img src="https://apartejs.dev/shots/2/kit-material.png" alt="An aparté chat drawn with Angular Material, asking before it books a table" width="320"></picture>

```bash
npm install @aparte/core @aparte/angular @aparte/kit-material
```

Name the two stylesheets in `angular.json`, after yours, which holds Material's theme:

```json
"styles": ["src/styles.scss", "@aparte/core/styles.css", "@aparte/kit-material/styles.css"]
```

Set the kit once, before the chat is on the page:

```ts
// main.ts
import { aparteGlobalConfig } from '@aparte/core';
import { materialKit } from '@aparte/kit-material';

aparteGlobalConfig.setKit(materialKit);
```

Every place that asks for a button, a menu or a question draws yours from then on: the row under a message,
the list of conversations, the choice of a model, an approval.

## Draw one of them yourself

`materialRoles` holds the eight drawings. Keep seven and write the last:

```ts
import { Component, input } from '@angular/core';
import { aparteGlobalConfig } from '@aparte/core';
import type { RoleProps } from '@aparte/core/kit';
import { defineKit, type RoleView } from '@aparte/angular/kit';
import { materialProviders, materialRoles } from '@aparte/kit-material';

@Component({
  selector: 'app-chat-button',
  template: `<button data-aparte-part="root" [disabled]="props().disabled" (click)="props().onAct()">{{ props().label }}</button>`,
})
class ChatButton implements RoleView<'button'> {
  readonly props = input.required<RoleProps<HTMLElement>['button']>();
}

aparteGlobalConfig.setKit(defineKit({
  contract: 1,
  name: 'mine',
  providers: materialProviders,
  roles: { ...materialRoles, button: { component: ChatButton } },
}));
```

## Its number

This package has a number of its own: it moves with Angular Material, whose releases are not aparté's. It asks for
the aparté that was out with it, or a later one of the same major: take both together.

The whole page: [The chat with Angular Material](https://apartejs.dev/guides/kit-material/).

## License

MIT. The icons are [Material Icons](https://github.com/google/material-design-icons), by Google, under Apache 2.0.
