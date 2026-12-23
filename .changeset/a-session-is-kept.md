---
'@aparte/core': minor
---

**Keep a session in a conversation: `linkConversation(session, manager, { id })`, from `@aparte/core/logic`.**

It opens the conversation, or creates it at the first message, saves it as it goes, and takes in what another chat or another tab wrote in it. `link.save()` settles once the store has everything.

On a page, a chat that opens another conversation draws another set of messages: a reply that ends late can no longer be written into, or saved over, the conversation opened since.
