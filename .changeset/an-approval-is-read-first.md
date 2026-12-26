---
'@aparte/core': patch
---

An approval is answered by a person who could read it: a double click, a key held down or a space pressed to scroll no longer says yes to a tool. Nothing to change in your code.

- **A double click on Approve answers one question.** The next one opened under the pointer, and the second click answered it too. A question now takes no pointer for half a second from the moment it is drawn, and never the end of a double click begun before it. The same goes for Skip, for the composer's button when it is the answer, and for a question brought back after "hide".
- **Enter held down answers one question**, not the ones that follow.
- **An approval that opens while nobody has the focus** takes it on the panel instead of its first option, so that the space bar goes on scrolling. The options are one Tab away, and Escape still refuses.
- The keyboard, a screen reader and a script answer at once. In a browser test, Playwright's `click()` waits for the option by itself.
