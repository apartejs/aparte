# @aparte/angular

The **Angular AI chat component** of [aparté](https://github.com/apartejs/aparte) — an ergonomic
`<aparte-chat>` standalone component (Angular 21 and 22, zone or zoneless) plus services (`AparteAiService`, `ConversationManagerService`) over the
framework-agnostic web components in `@aparte/core`.

<a href="https://apartejs.dev/templates/assistant/"><picture><source media="(prefers-color-scheme: dark)" srcset="https://apartejs.dev/shots/2/chat-dark.png"><img src="https://apartejs.dev/shots/2/chat.png" alt="An aparté chat: the conversation list, a question, and the assistant's reply — its reasoning, a weather card and the answer — above the composer"></picture></a>

Tested in CI with Angular 21 and 22, zoneless, and in Angular 21 and 22 SSR apps rendered on the
server and hydrated with no mismatch — no `@defer` needed. `<ng-template aparteToolUI="…" let-tool>`
draws a tool call with your own components, injected from where you declare it.

```bash
npm install @aparte/angular @aparte/core @aparte/kit @angular/core @angular/common rxjs
```

<!-- doc-check: skip excerpt — `App` is the reader's root component, and @angular/platform-browser is theirs to install -->
```ts
// main.ts
import { bootstrapApplication } from '@angular/platform-browser';
import { provideAparte } from '@aparte/angular';

bootstrapApplication(App, {
  providers: [provideAparte({ clientOptions: {} })],
});
```

```ts
// chat.component.ts
import { Component } from '@angular/core';
import { AparteChatComponent, type AparteMessage } from '@aparte/angular';
import { setupAparteKit } from '@aparte/kit';

setupAparteKit();

@Component({
  standalone: true,
  imports: [AparteChatComponent],
  template: `
    <aparte-chat style="height: 32rem" (messagesChange)="messages = $event">
      <p slot="empty-state">Ask me anything…</p>
    </aparte-chat>
  `,
})
export class Chat {
  // The chat owns its thread; observe via (messagesChange). The user's message is
  // appended for you on send — don't push it back through [messages].
  messages: AparteMessage[] = [];
}
```

```css
/* src/styles.css: a stylesheet imported in a component is built, and never linked in the page */
@import '@aparte/kit/styles.css';
```

`@aparte/core`, `@angular/core`, `@angular/common` and `rxjs` are **peer dependencies**.

Every `<aparte-*>` element has a **standalone directive** whose selector is the tag — typed `@Input()`s
that write attributes, one typed `@Output()` per event, and no `CUSTOM_ELEMENTS_SCHEMA` in your
component. Import what you use or `APARTE_ELEMENT_DIRECTIVES` for all of them.
`<aparte-ui name="my-widget">` remains for an element aparté does not define.

**On the Angular version.** The peer range is `^21.0.0 || ^22.0.0`, and both are proven rather than
assumed. The package is compiled on 21 in Angular's partial mode, which Angular guarantees a newer
app can link; its specs run there, under zone.js and zoneless, and in a server render. The repo's
Angular example runs on 21 and on 22, zoneless, driven in a real browser, and so does an SSR app.
The next major joins when it is driven the same way, not before.

> ESM-only. See the docs for the full API. Part of the aparté monorepo.
