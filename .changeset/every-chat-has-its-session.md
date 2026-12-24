---
'@aparte/core': minor
---

**Read and drive a chat of the page from code: `sessionOf(element)`. Show a session of yours in a chat: `attachSession(element, session)`.**

`sessionOf(chat)` gives the chat's messages, its reply, what waits for the person and what waits its turn, with `send`, `stop`, `edit`, `answer`. A message sent during a reply waits its turn. Ask each time you act rather than keep it: each conversation the chat opens has a session of its own, and one whose conversation was left refuses to act. It is `null` when no `AparteClient` answers the chat.

What the chat showed is left first, as when another conversation is opened. A session given with `attachSession` goes on when it is shown no more, and shows in one chat at a time; the chat given back starts empty.

A chat that is unmounted cuts the reply it was writing, and keeps what had arrived (`interrupted: 'page'`): it used to go on, paid for, with nobody to save its end.
