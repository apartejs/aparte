---
'@aparte/core': patch
---

**A question left open, an answer given just before leaving and a half-written reply are there when the person comes back.**

What a chat holds at the moment it goes (unmounted, hidden, archived, its session closed) is now the last thing it writes. A turn that was still ending wrote over it.

- A yes given right before leaving, which had run nothing yet: the question is asked again, where its row said *Stopped* for good. The same for the answer to a server's pause, which the server never got.
- A chat hidden and shown again while the store still creates its conversation has its question and what came of its reply. It came back empty.
- Archiving or deleting a conversation right after a message stops everything in it, even before the model was asked: its request left, and its tools ran.
- A link opened while the list of conversations is still read no longer empties a chat where a message was sent meanwhile, and what a slow store gives back late no longer lands in the conversation opened since. It opens too when the chat was moved in the page meanwhile.
- With a title provider, the first question is saved at once, under its first words, and its title comes after. A page closed while the title was being made lost the question.
- What the store refused is written as the page closes, if it answers again.
- A chat hidden on its question and shown again asks it in plain HTML too, with the same controller.
- What is written after the conversation being read was deleted begins another one, and the model is asked.
- A message that waited for a reply is back in the field of a chat hidden and shown again.
- With `keepDrafts`, the text being typed is kept when the page closes or the chat goes, and not only when another conversation is opened.

`client.stop()` is the page that leaves, and not the person who presses Stop: what a kept conversation left to answer is asked again. **A Stop button of your own calls `client.abort()`.**
