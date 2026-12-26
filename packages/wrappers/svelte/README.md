# @aparte/svelte

The **Svelte AI chat component** of [aparté](https://github.com/apartejs/aparte) — an ergonomic
`<AparteChat>` for Svelte 5, in runes, over the framework-agnostic web components in `@aparte/core`.

<a href="https://apartejs.dev/templates/assistant/"><picture><source media="(prefers-color-scheme: dark)" srcset="https://apartejs.dev/shots/2/chat-dark.png"><img src="https://apartejs.dev/shots/2/chat.png" alt="An aparté chat: the conversation list, a question, and the assistant's reply — its reasoning, a weather card and the answer — above the composer"></picture></a>

Snippets, `bind:messages`, callback props, and `<AparteToolUI>` to draw a tool call with your own
component. Tested in CI with Svelte 5, and in a SvelteKit 2 page rendered on the server and hydrated
with no mismatch.

The package ships its `.svelte` files under the `svelte` export condition, so **your** compiler builds
them — how a Svelte component library is meant to be published. `@aparte/svelte/runes`, the name of
this entry in 1.x, still works. On Svelte 4, keep every `@aparte/*` package at 1.x.

```bash
npm install @aparte/svelte @aparte/core @aparte/kit svelte
```

```svelte
<script lang="ts">
  import { AparteChat, createAparteClient, type AparteMessage } from '@aparte/svelte';
  import { setupAparteKit } from '@aparte/kit';
  import '@aparte/kit/styles.css';

  setupAparteKit();
  let messages = $state<AparteMessage[]>([]);
  createAparteClient();
</script>

<AparteChat style="height: 32rem" bind:messages />
```

The user's message is appended automatically on send — don't add it yourself. `onmessageSent` is
optional and only for side-effects (scroll, analytics). `createConversations()` lists and switches
saved conversations, and `createAparteSession()` holds a conversation of your own.

`@aparte/core` and `svelte` are **peer dependencies**.

Every `<aparte-*>` tag is declared through `SvelteHTMLElements`, so `svelte-check` covers its
attributes and its events. `<AparteUi name="my-widget" />` remains for an element aparté does
not define.

> ESM-only. See the docs for the full API. Part of the aparté monorepo.
