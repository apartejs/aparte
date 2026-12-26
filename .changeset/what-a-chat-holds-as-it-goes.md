---
'@aparte/core': patch
---

**A question left open, an answer given just before leaving and a half-written reply are there when the person comes back.**

What a chat holds at the moment it goes (unmounted, hidden, archived, its session closed) is now the last thing it writes. A turn that was still ending wrote over it.

**A Stop button of your own calls `client.abort()`.** `client.stop()` is the page that leaves: what a kept conversation left to answer is asked again.

- A yes given right before leaving, which had run nothing yet, is asked again, where its row said *Stopped* for good. So is an answer to a server's pause that the server never got.
- A chat hidden and shown again keeps its question, its reply and the message that waited, and asks what it was asking.
- Archiving or deleting a conversation right after a message stops everything in it, its request and its tools included. What is written after a deletion begins another conversation.
- A link opened while the list of conversations is still read no longer empties a chat where a message was sent meanwhile.
- With a title provider, the first question is saved at once, and its title comes after.
- What the store refused is written as the page closes, if it answers again.
- With `keepDrafts`, the text being typed is kept when the page closes or the chat goes, and not only when another conversation is opened.
