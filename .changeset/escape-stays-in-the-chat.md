---
'@aparte/core': patch
---

In a dialog of your app, Escape closes what is open in the chat, not the dialog around it. Nothing to change in your code.

Radix, shadcn, Skeleton and Mantine dialogs hear the key before anything inside them. A menu, a list, a rename, a message being edited, a question, a source card or the launcher now answers first, and the next Escape is the dialog's. Outside a dialog nothing changes.
