---
'@aparte/core': patch
'@aparte/react': patch
'@aparte/vue': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

**What is being typed stays in the field until another conversation is opened.**

Choosing again the conversation that is open, a list that ends loading, a slow deletion or an answer given in another tab emptied it.

- A `conversationId` given before its manager is registered (`useConversationManager().init()` in an effect) opens once it is. The chat stayed empty, and the next message began another conversation. `setConversationManager()` now tells those who listen to the config.
- With `keepDrafts`, a tab whose field was not touched no longer erases the draft of another tab, when it closes or opens another conversation.
- `conversationId={null}` opens a new chat while the store still creates the first conversation, and `onConversationCreated` is called for one created while the chat was hidden.
- A chat with no conversation manager, hidden during a reply and shown again, no longer believes that it is still answering.
