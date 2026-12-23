---
'@aparte/core': major
---

**Two chats on a page answer at the same time: a message sent in one no longer stops the reply in the other. For the earlier behaviour, call `client.abort()` before you send.**

One `AparteClient` answers every chat of a page, and each chat has its own turn now: its own request, its own approval, its own Stop.

- Two approvals can wait together, one in each chat.
- An `aparte-abort` whose `targetId` names a chat stops that chat only, and a chat at rest stops nothing. With no `targetId`, or an id no chat of the page has, every reply stops, as before. So does `client.abort()`.
- A client per chat, scoped with `scopeToTargetId`, is needed only when the chats' options differ. It then answers its chat alone: the page's client leaves it to it, on the same config too.
- What waits in the queue during a reply belongs to the chat: a composer drawn again in the chat meanwhile shows it, and sends it. A composer placed outside its chat still keeps its own.
- A method you replaced on aparté's own transcript (`viewport.appendMessage = …`) no longer sees the writes of a turn: listen to the `aparte-message-*` events, or to `observeRunEvents()`. An element of yours is written through its methods, as before.
