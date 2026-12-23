---
'@aparte/core': patch
---

Messages queued behind a reply no longer follow you into another conversation. Nothing to change in your code.

- With `setQueueWhileStreaming(true)`, opening another conversation, or a new chat, stops the reply, and what waited behind it fell into the message box of the conversation being opened, one Enter away from being sent there.
- With `keepDrafts`, it could be lost: the draft of the other conversation was written over it.
- What waits now stays with the conversation it was written in, files included. It comes back in the box, unsent, when that conversation is opened again on the same page. It is kept in memory: a reload loses it.
