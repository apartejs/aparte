---
'@aparte/core': patch
---

**Six ordinary gestures around a reply no longer lose words.**

- **Choosing again the conversation that is open, while it answers.** The reply was replaced by its last saved copy, and the rest of it went nowhere. The chat now stays as it is.
- **Leaving a new conversation before the store has created it.** Opening another one deleted it, question and reply, and "New chat" did nothing. It is now kept with both, and opening it again before the store has answered shows them (a chat that keeps a list of its own, with no thread of ours, shows them once it has).
- **Archiving the open conversation while it answers.** What was written since the last save was lost, tool calls that had run included. It is saved first, and marked as cut.
- **`unbind()` on a controller while its chat answers.** The request went on, and its tool could ask for an approval in another chat of the page. The reply is cut, as in the wrappers.
- **Sending by code while a conversation is still being read** (`aparte-send`, `sessionOf(chat).send()`). The message now waits for it. If another conversation is opened first, or this one cannot be read, it is not sent: a warning says so, and `send()` answers `refused`.
- **Emptying the thread during a reply, then opening another chat.** The button stayed on "Stop" and the next message did not leave.

A save the store refuses is now a console warning, where the page got an unhandled rejection; the next save carries what it held.
