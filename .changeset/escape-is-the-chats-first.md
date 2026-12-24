---
'@aparte/core': minor
---

In an app's own dialog, Escape now closes what is open in the chat, and the dialog stays. Nothing to change.

The dialogs of Radix, Mantine and the libraries built on Zag hear the key before anything inside them does. Escape in a menu, in a list, in a question of the chat, or while a message was being edited closed the app's dialog as well, and the text with it. The chat now takes the key first for what it draws; with nothing of its own open, the key is the app's.
