---
"@aparte/core": patch
---

A kit of components is no longer asked to draw a button without your app's contexts, when the message leaves in the same moment. Nothing to change in your code.

A framework draws a turn after it is asked. A message removed in that turn was out of the page by then, so the place of the app was not found: a component that needs its provider threw, and Vuetify wrote errors in the console. The place is now the one the button was asked at.
