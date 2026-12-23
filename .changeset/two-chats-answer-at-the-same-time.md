---
'@aparte/core': major
---

**Two chats on a page answer at the same time: a message sent in one no longer stops the reply in the other. For the earlier behaviour, call `client.abort()` before you send.**

One `AparteClient` answers every chat of a page, and each chat has its own turn now: its own request, its own approval, its own Stop.

- Two approvals can wait together, one in each chat.
- An `aparte-abort` whose `targetId` names a chat stops that chat only, and a chat at rest stops nothing. With no `targetId`, or an id no chat of the page has, every reply stops, as before. So does `client.abort()`.
- A client per chat, scoped with `scopeToTargetId`, is needed only when the chats' options differ.
- What waits in the queue during a reply belongs to the chat: a composer drawn again in the meantime shows it, and sends it.
