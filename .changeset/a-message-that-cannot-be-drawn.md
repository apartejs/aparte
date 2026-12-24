---
'@aparte/core': patch
---

**A stored message that cannot be drawn no longer takes the ones after it with it.**

A tool's renderer that threw on an old result, or a text that came back `null`, stopped the conversation from loading at that message: the next ones were not shown, and the first message sent then saved the conversation without them. The part that cannot be drawn is now shown as text (its words, or its tool's name), the error is in the console, and everything else is drawn and kept. The same holds for a renderer that throws during a reply, which goes on.
