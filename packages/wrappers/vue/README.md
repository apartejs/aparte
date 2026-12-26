# @aparte/vue

The **Vue AI chat component** of [aparté](https://github.com/apartejs/aparte) — an ergonomic
`<AparteChat>` (Vue 3.5+) plus composables (`useAparteChat`, `useAparteClient`, `useConversationManager`) over the
framework-agnostic web components in `@aparte/core`.

<a href="https://apartejs.dev/templates/assistant/"><picture><source media="(prefers-color-scheme: dark)" srcset="https://apartejs.dev/shots/2/chat-dark.png"><img src="https://apartejs.dev/shots/2/chat.png" alt="An aparté chat: the conversation list, a question, and the assistant's reply — its reasoning, a weather card and the answer — above the composer"></picture></a>

Tested in CI with Vue 3.5, and in a Nuxt 3 page rendered on the server and hydrated with no
mismatch. `<AparteToolUI name="…" v-slot="{ tool }">` draws a tool call with your own component,
with what your app provides.

```bash
npm install @aparte/vue @aparte/core @aparte/kit vue
```

```vue
<script setup lang="ts">
import { AparteChat, useAparteChat } from '@aparte/vue';
import { setupAparteKit } from '@aparte/kit';
import '@aparte/kit/styles.css';

setupAparteKit();
const chat = useAparteChat();
</script>

<template>
  <AparteChat
    style="height: 32rem"
    :ref="chat.chatRef"
    :messages="chat.messages.value"
    @messages-change="chat.onMessagesChange"
  />
</template>
```

The user's message is appended automatically on send — don't add it yourself. `@message-sent` is
optional and only for side-effects (scroll, analytics).

`@aparte/core` and `vue` are **peer dependencies**.

Every `<aparte-*>` tag is declared through Vue's `GlobalComponents`, so `vue-tsc` checks its
attributes in any template. `<AparteUi name="my-widget" />` remains for an element aparté does not
define.

> ESM-only. See the docs for the full API. Part of the aparté monorepo.
