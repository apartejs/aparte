---
"@aparte/core": patch
---

A double click on "Approve" no longer approves the next question too. Nothing to change in your code; a test written with `user-event` may need one option.

When a model asked for several tools at once, the next question opened under the pointer a few milliseconds later, and the second click of a pair answered it before anyone could read it. An approval or a question that has just opened, or that is brought back after "Hide for now", now takes no pointer for half a second, and neither does the composer's button when it is the one that answers. The keyboard and a screen reader answer at once, as before.

Playwright's `click()` waits for it by itself. With `user-event`, set `pointerEventsCheck: 0`, or press the option from the keyboard.
