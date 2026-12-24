---
'@aparte/core': patch
---

**A copy of the message list handed back late no longer takes the place of the reply being written.**

A controlled chat whose parent hands back a copy (`setMessages(l.map((m) => ({ ...m })))`, a serialised store) a little late had its reply replaced by that older copy, and what had come since was gone from the screen and from the app's list. A copy made while the reply was being written, and behind it, now keeps what came since, during the reply and after its end; what the parent put on the message (`metadata`) is kept too. A list that has other words, or more, is taken as it is, as is one without the reply: an app that writes its replies itself, in its own state, sees no change.
