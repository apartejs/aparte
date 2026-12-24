---
'@aparte/core': patch
---

**An app that keeps its own copy of the message list no longer loses pieces of a reply while it arrives.**

A controlled chat whose parent hands back a copy (`setMessages(l.map((m) => ({ ...m })))`, a serialised store) a little late had its reply replaced by that older copy, and what had come since was gone from the screen and from the app's list. The reply being written is the chat's until it is over; the rest of the list is the parent's, which may still take the reply out. An app that writes its replies itself, in its own state, sees no change.
