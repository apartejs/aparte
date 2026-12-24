---
"@aparte/core": patch
---

A double click on "Approve" no longer approves the next question too.

When a model asked for several tools at once, the next question opened under the pointer a few milliseconds later, and the second click of a pair answered it before anyone could read it. An approval or a question that has just opened, or that is brought back after "Hide for now", now takes no pointer for half a second. The keyboard and a screen reader answer at once, as before.

Playwright's and Cypress's `click()` wait for it by themselves. A test written with `user-event` needs `pointerEventsCheck: 0`, or presses the option from the keyboard.
