---
'@aparte/core': patch
'@aparte/react': patch
---

**A chat out of sight keeps its approval mode, and a chat that takes its place goes on with its question.**

- A chat behind a tab (`<KeepAlive>`, a view that is detached) or hidden by the page keeps the mode it was left in. *Auto*, chosen in another chat of the page, ran its commands with no question.
- A chat drawn in the place of another (a panel that goes full page) asks the question that was open there, and shows the words already received.
- With two chats, or two sessions, on the same conversation, the one that stays reads what the other left before it goes on: it asks what is still open, and never again for what ran.
- A client started after its chats (`useAparteClient` beside `<AparteChat>`) asks what waits in the conversations already open.
