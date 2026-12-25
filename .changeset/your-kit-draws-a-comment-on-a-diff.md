---
'@aparte/plugin-diff': major
---

A test or a stylesheet that reaches inside the comment form of a diff needs a change; an app does not.

The field a reader writes a comment in, "Comment" and "Cancel" are drawn by the chat's kit now: aparté's look, your own components, or the browser's elements. With aparté's look they are where they were.

- **`.aparte-diff-form__input`, `.aparte-diff-form__submit` and `.aparte-diff-form__cancel` are the box around the field and the buttons.** To click, fill or focus one, reach the `textarea` or the `button` inside; in a test, look for it by its name ("Comment on line 12", "Comment", "Cancel").
- **`.aparte-diff-form` is a `<div>`**, where it was a `<form>`, and `.aparte-diff-form__label` is gone: the label is the field's own.
- **Closing the form gives the focus back to the line**, and never drops it on the page when the lines it was about have left the change.
- **The other buttons of the view** (a file's header, the actions of a hunk, "Show 24 unchanged lines") wear the classes your kit gives a button, and follow a kit set later.
