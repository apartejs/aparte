---
'@aparte/core': minor
---

Tabs you ask for with `mountTabs()` are words on a line in aparté's look, no longer a segmented control. Nothing to change in the chat, whose own tabs keep their look.

Two additions, for the author of a plugin or of a kit:

- `roleClass(element, 'menu', 'badge')` gives the class of a short word at the end of an entry, and a kit can name it (`classes.menu.badge`).
- The button that opens a tool call elsewhere can be found by `[data-aparte-part="open"]`.
