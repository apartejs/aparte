---
'@aparte/core': patch
'@aparte/plugin-artifacts': patch
'@aparte/plugin-cards': patch
'@aparte/plugin-diff': patch
'@aparte/plugin-model-selector': patch
'@aparte/plugin-subagents': patch
---

Escape closes what is open in the chat, and no longer the dialog your app put the chat in. Nothing to change in your code.

- An Escape used by a menu, a select, a rename, an edited message, a question or a panel now stops there. It was only marked as used (`defaultPrevented`), which the dialogs of some UI kits, Bits UI and Angular Material among them, do not look at. If you listen for those Escapes on the document yourself, listen in the capture phase.
- **Tab reaches the action bar of a reply with nothing to copy.** Copy is hidden there, and it kept the bar's one tab stop, so Retry was out of the keyboard's reach.
- **In a question with "Other…", an arrow that lands on it stays in the list**, with the field open below it. The focus jumped into the field.
- **Ticking another box while "Other…" is ticked keeps the focus on that box.** It went to the field too.
