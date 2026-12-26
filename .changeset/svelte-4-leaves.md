---
'@aparte/svelte': minor
---

What is written for Svelte 4 is deprecated: `createAparteChat`, `createConversationManager`, and the `AparteChat` and `AparteUi` of the package's root. On Svelte 5, import from `@aparte/svelte/runes`.

2.0 needs Svelte 5, and its root is what `/runes` is today: `bind:messages` in place of `createAparteChat()`, `createConversations()` in place of `createConversationManager()`, snippets in place of slots. An app that stays on Svelte 4 stays on 1.x.
