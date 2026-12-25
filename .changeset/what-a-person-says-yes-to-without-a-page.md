---
'@aparte/core': minor
---

For a screen you draw without a page, `@aparte/core/logic` also gives `toolInputLines`, `describeToolInput` and `showHidden`: what a person reads before they approve a tool call. Nothing to change in a web app.

`toolInputLines(input)` is one line for each argument, its name and its value, with a `command` first; `null` when there is none, or when the arguments are not an object. `describeToolInput(input)` is then everything the tool receives, as text, and `''` when it receives nothing. `showHidden(text)` is for a name you put in the question. The three spell out the characters nobody sees, as the approval panel does on a page.
