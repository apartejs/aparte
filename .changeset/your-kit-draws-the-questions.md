---
'@aparte/core': major
'@aparte/locales': minor
---

A test or a stylesheet that reaches inside a question or an approval needs a change; an app does not.

Their answers, "Other…", the steps of a form, the text fields, Skip and the button that puts them aside are now drawn by the chat's kit. With aparté's look, they are where they were.

- **`.aparte-approval-option`, `.aparte-elic-option--command`, `.aparte-elic-skip`, `.aparte-elic-hide` and `.aparte-elic-reveal` are the box around the button.** A script or a test that clicks one still presses it. A person has to click the button: a margin or a padding your stylesheet gives the box is empty room, so give it to the button inside. To give it the focus, or to draw it, reach the button inside; in a test, look for it by its name.
- **What was inside them is the kit's**: `.aparte-elic-option-body`, `-title`, `-desc` and `-badge`, `.aparte-elic-control`, `.aparte-elic-step` and `data-shortcut` are gone, and an answer with a box or a radio no longer wears `.aparte-elic-option`. A step is a `role="tab"`. The number that presses an answer is written in its button and is no part of its name: `textContent` reads "Approve1", the accessible name "Approve".
- **`.aparte-elic-text`, `.aparte-elic-other-input` and `.aparte-approval-instruction` are the box around the field.** "Other…" among several answers opens its field under the list, no longer in its own row.
- **A step already answered says so to a screen reader**, where its tick was silent: `elicitationAnswered` in a locale, translated in `@aparte/locales`.
- **A long question scrolls and leaves its answers their room**, and it stands beside Skip whatever the language: `--aparte-elic-dismiss-room` does nothing any more.
- **An approval follows the scales of the theme**: `--aparte-approval-option-radius`, `--aparte-approval-option-size` and `--aparte-elic-input-size` default to them, so square corners are square there too.
- **`buildElicitationPanel` and `buildApprovalPanel` take the element to fill** as a last argument. Put it in the chat first, and the kit of that chat draws in it.
