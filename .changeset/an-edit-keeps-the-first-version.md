---
'@aparte/core': major
---

**Editing a sent message keeps the old one as another version. To drop it as before, call `sessionOf(chat).edit(id, text, { mode: 'replace' })`.**

The message shows `‹2/2›` like a regenerated reply does, and going back to `‹1/2›` brings the first message with its answers.
