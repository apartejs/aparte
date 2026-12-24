---
'@aparte/core': patch
'@aparte/react': patch
---

**A chat out of sight keeps its approval mode, and a chat that takes its place goes on with its question.**

- A chat behind a tab (`<KeepAlive>`, a view that is detached) keeps the mode it was left in, as a conversation left with its reply going on does. *Auto*, chosen in another chat of the page, ran its commands with no question. Back on it, the switch goes back to that mode.
- A chat drawn in the place of another (a panel that goes full page, a page transition) asks the question that was open there, and shows the words already received.
- A client started after its chats (`useAparteClient` beside `<AparteChat>`) asks what waits in the conversations already open.
