---
'@aparte/core': patch
---

A reply being written renders your React, Vue, Svelte or Angular app once a frame, no longer once a word.

With `messages` or `onMessagesChange` bound, each piece of text gave the framework the whole list again. In React, at 1,000 messages, a piece now costs about a fifth of what it did. The end of a reply, a tool's line and any change of yours are still given at once, and a tab nobody looks at gets its text four times a second.
