---
'@aparte/core': major
'@aparte/locales': minor
---

A test or a stylesheet that reaches inside a question or an approval needs a change; an app does not.

Their answers, "Other…", the steps of a form, the text fields, Skip and the button that puts them aside are drawn by the chat's kit. With aparté's look, they are where they were.

- **`.aparte-approval-option`, `.aparte-elic-option--command`, `.aparte-elic-skip`, `.aparte-elic-hide` and `.aparte-elic-reveal` are the box around the button.** A script or a test that clicks one still presses it. To give it the focus, a margin or a colour, reach the button inside: room your stylesheet gives the box is empty.
- **`.aparte-elic-text`, `.aparte-elic-other-input` and `.aparte-approval-instruction` are the box around the field.**
- **Gone**: `.aparte-elic-option-body`, `-title`, `-desc` and `-badge`, `.aparte-elic-control`, `.aparte-elic-step`, `data-shortcut`, and `.aparte-elic-option` on an answer with a box or a radio. Look for an answer by its role and its name, for a step by `role="tab"`. The number that presses an answer is in the text of its button and not in its name: `textContent` reads "Allow1", the accessible name "Allow".
- **`buildElicitationPanel` and `buildApprovalPanel` take the element to fill** as a last argument. Put it in the chat first, and the kit of that chat draws in it.
- **An approval follows the scales of the theme**: `--aparte-approval-option-radius`, `--aparte-approval-option-size` and `--aparte-elic-input-size` default to them. `--aparte-elic-dismiss-room` does nothing any more.

A step already answered says so to a screen reader (`elicitationAnswered` in a locale), and a long question scrolls and leaves its answers their room.
