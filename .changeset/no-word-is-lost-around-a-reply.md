---
'@aparte/core': patch
'@aparte/react': patch
'@aparte/vue': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

An ordinary gesture around a reply no longer loses a question or a reply. Nothing to change in your code.

- **The open conversation, clicked again in the list during its reply**, stays as it is. The reply was erased, on screen and in the store.
- **Another conversation, or "New chat", asked for before the store had created the first one**: its question and its reply are kept in the list. They were deleted, and "New chat" did nothing.
- **A message sent while the list of conversations is still loading** stays on screen and is saved. A link to a conversation no longer opens over it, and `init(adapter)` gives the chat its manager before the list is read.
- **A conversation still being read when its chat goes away** no longer lands in the one opened next, nor over it in the store. A message your code sends meanwhile is answered once the conversation is there.
- **A conversation archived during its reply** keeps what was written until then.
- **With `keepDrafts`**, coming back too fast no longer gives a conversation the draft of another.
