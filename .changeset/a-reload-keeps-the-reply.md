---
'@aparte/core': patch
---

**With a store that writes at once (`localStorage`, `sessionStorage`), a reply cut by a reload in Firefox is written again when its first save was stopped.**

Firefox stops the script of a page that is going away, wherever it stands. Stopped with that write begun, the save made as the page hides was lost, and the one made by the next event found nothing new to write: the conversation came back with the question and no reply. A store that answers later (IndexedDB, your server) may still be cut by the page's end, as before: the save made every few seconds while a reply streams (`saveWhileStreaming`) is what covers it.
