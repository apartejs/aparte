---
'@aparte/core': major
---

**A message you read from the chat no longer changes under you: read it again with `getMessages()`, and change it with `updateMessage()`.**

`getMessages()`, `getMessage()` and the detail of a message event used to hand over the chat's own object: its text grew while the reply streamed, and writing in it changed the chat without redrawing it. Every write now puts a new object in the transcript, message and segment. An app that compares messages by reference (a memo, a signal, a store) sees each change, and a copy it kept stays a copy.

- An app that read a message once and watched it fill must read it again, on `aparte-message-done` for instance.
- An app that wrote `message.metadata = …` in place calls `updateMessage(id, { metadata })`, and `updateSegment` for a segment.
- `<aparte-chat-bubble>` replaces the segment it streams into instead of growing the one it was given.
