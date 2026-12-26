---
'@aparte/core': patch
---

**Five ordinary gestures around a reply no longer lose words.**

- **Choosing again the conversation that is open, while it answers.** The rest of the reply went nowhere. The chat now stays as it is.
- **Leaving a new conversation before the store has created it.** Question and reply were deleted. They are kept, and shown when it is opened again.
- **Archiving the open conversation while it answers.** What was written since the last save was lost. It is saved first, and marked as cut, with its images.
- **Sending by code while a conversation is still being read** (`aparte-send`, `sessionOf(chat).send()`). The message now waits for it. If another conversation is opened first, or this one cannot be read, it is not sent: a warning says so, and `send()` answers `refused`.
- **Emptying the thread during a reply, then opening another chat.** The button stayed on "Stop" and the next message did not leave.

A save the store refuses is now a console warning, where the page got an unhandled rejection; the next save carries what it held.
