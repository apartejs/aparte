---
'@aparte/core': patch
'@aparte/react': patch
'@aparte/vue': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

A chat shows the conversation you name, whatever else changes in the same render; there is nothing to change.

- `conversationId` given as `session` goes away, or beside another `config`, opened an empty chat, and the next message started a conversation of its own.
- The list you keep from the messages event is no longer emptied by a session closed as its chat leaves, and a reply cut as its chat leaves no longer streams for ever in it: the next chat given the list, in the same page, marks it (`status: 'completed'`, `interrupted: 'page'`), and tells you.
- A chat given a session with messages draws them in its first render, a server's included.
- Two warnings about a session no longer appear when the props are right.
