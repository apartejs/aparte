---
'@aparte/core': patch
---

**Six ordinary gestures around a reply no longer lose words.**

- **Choosing again the conversation that is open, while it answers.** The reply was replaced by its last saved copy, and the rest of it went nowhere. The chat now stays as it is.
- **Opening another conversation, or a new chat, before the store has created the one just started.** The question and its reply were deleted, or "New chat" did nothing. The conversation is now in the list with both.
- **Archiving the open conversation while it answers.** What was written since the last save was lost, tool calls that had run included. It is saved first, and marked as cut.
- **`unbind()` on a controller while its chat answers.** The request went on, and its tool could ask for an approval in another chat of the page. The reply is cut, as in the wrappers.
- **Sending by code while a conversation is still being read** (`aparte-send`, `sessionOf(chat).send()`). The message now waits for it. If another conversation is opened first, it is not sent, and a warning says so.
- **Emptying the thread during a reply, then opening another chat.** The button stayed on "Stop" and the next message did not leave.
