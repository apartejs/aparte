---
'@aparte/react': patch
'@aparte/vue': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

A message sent while the saved conversations are still being read is kept in a conversation. Nothing to change in your code.

`init(adapter)` of `useConversationManager`, `createConversations` and `ConversationManagerService` gave the chat its manager once the list was read. A first message sent before that was answered, but it was saved nowhere, and a runner received no `conversationId`. If you register a manager yourself, call `setConversationManager(manager)` before `await manager.init()`.
