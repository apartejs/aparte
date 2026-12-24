---
'@aparte/core': patch
---

`updateMessage(id, { content: undefined, segments })` draws the message again instead of throwing.

The conversation had taken the change, and the screen kept the old words. The same with `segments: undefined`.
