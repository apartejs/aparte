---
"@aparte/svelte": major
"@aparte/plugin-model-selector": major
---

`@aparte/svelte` is for Svelte 5.29 or later, and its root is the components that were at `/runes`. If you import `@aparte/svelte/runes`, change nothing: it still works.

The component written in Svelte 4's syntax is gone, with `createAparteChat()` and `createConversationManager()`. If you import `@aparte/svelte`, write `onmessageSent={(detail) => …}` for `on:messageSent={(e) => …}`, a snippet for a slot, `bind:messages` for the store, and `createConversations()` for the saved conversations: the guide to 2.0 has them side by side. An app on Svelte 4 keeps every `@aparte/*` package at 1.x.

`@aparte/plugin-model-selector` takes the same range of Svelte as its optional peer.
