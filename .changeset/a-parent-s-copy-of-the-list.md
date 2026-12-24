---
'@aparte/core': patch
'@aparte/svelte': patch
---

**A copy of the message list handed back late no longer takes the place of what came since.**

A controlled chat whose parent hands back a copy (`setMessages(l.map((m) => ({ ...m })))`, a serialised store) a little late had its reply replaced by that older copy, and what had come since was gone from the screen, from the app's list and from the disk. A copy made while the reply was being written, and behind it, now keeps what came since: during the reply, after its end, after a server's pause, and when a database gave its keys back in another order. What the parent put on the message (`metadata`) is kept too. A list that has other words, or more, is taken as it is, as is one without the reply: an app that writes its replies itself, in its own state, sees no change.

- A list of the conversation just left, or an empty one, handed back while the next one opens is not written over it. A parent that holds the list is told once what the conversation it opened holds.
- To write a finished reply again in place, leave its `isStreaming` as it is. With `true`, or without the field, an emptied message reads as an older copy of that reply.
