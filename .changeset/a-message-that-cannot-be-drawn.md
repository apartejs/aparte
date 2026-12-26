---
'@aparte/core': patch
'@aparte/angular': patch
---

A message that cannot be drawn no longer takes the page, or the messages after it, with it. Nothing to change in your code.

- **In React, a file or a tool result your renderer no longer reads removed the whole app from the page.** The part that fails is now shown as text (its words, the tool's name or the file's name), the rest is drawn, and the console says which one failed.
- **A conversation opened only as far as such a message**, and the next message sent saved it without the ones after it. They stay, on screen and in the store.
- **In Angular, a card that throws on an old result** stayed half drawn in the page, and its error came back at every refresh. Its view is destroyed, and the tool's name stands in its place.
- A message handed back with a plain text in place of its parts, or without its files, is drawn that way. A `content` of `null` no longer writes "null".
- A conversation opened while the chat is out of the page (Vue's `<KeepAlive>`) has its replies when the chat comes back. They were blank.
