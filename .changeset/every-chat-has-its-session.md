---
'@aparte/core': minor
---

**Read and drive a chat of the page from code: `sessionOf(element)`. Show a session of yours in a chat: `attachSession(element, session)`.**

`sessionOf(chat)` gives the chat's messages, its reply, what waits for the person and what waits its turn, with `send`, `stop`, `edit`, `answer`. Ask again after the chat opens another conversation (`aparte-conversation-loaded`): each has a session of its own. It is `null` when no `AparteClient` answers the chat.

A session given with `attachSession` goes on when it is shown no more. One session shows in one chat at a time.

A chat that is unmounted cuts the reply it was writing, and keeps what had arrived (`interrupted: 'page'`): it used to go on, paid for, with nobody to save its end.
