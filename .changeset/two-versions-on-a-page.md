---
'@aparte/core': minor
---

A 1.x and a 2.0 can share a page: an app you upgrade, and a widget that has not been, such as the n8n chat. Load yours first.

The first to load defines the elements for both. A chat now reads the settings of the version that answers it, so its replies are formatted, and an approval is shown to the person, whichever version draws it. Before, the reply came as plain text and the tool ended as stopped, with nobody asked.

If the other version loaded first, the console says so once: your chat works, drawn as that version draws it, without your kit. Load yours first to have it. The two stylesheets are the page's, and the last one gives both chats its colours. A client of each version that answers the whole page gives two replies to each message, and the console says to name one's chat with `scopeToTargetId`.
