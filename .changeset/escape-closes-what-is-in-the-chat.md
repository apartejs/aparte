---
'@aparte/plugin-triggers': patch
'@aparte/plugin-cards': patch
'@aparte/core': patch
---

With the chat in a dialog of your app, Escape closes the list of "/", a picture in full or the Quote button, and your dialog stays open. Nothing to change in your code.

Radix, Mantine, Vuetify and others hear the key before anything inside their dialog does, so theirs closed too, with the message being written in it. These three now take the key first, as the menus, the questions and an edited message already did.
