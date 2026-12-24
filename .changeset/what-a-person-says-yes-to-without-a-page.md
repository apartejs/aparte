---
'@aparte/core': minor
---

For a screen you draw without a page, `@aparte/core/logic` also gives `describeToolInput` and `showHidden`: what a person reads before they approve a tool call. Nothing to change in a web app.

`describeToolInput(input)` is everything the tool receives, as text, and `''` when it receives nothing. `showHidden(text)` is for a name you put in the question. Both spell out the characters nobody sees, as the approval panel does on a page.
