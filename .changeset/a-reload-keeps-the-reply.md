---
'@aparte/core': patch
---

**A reply being written when the person reloads the page in Firefox is no longer lost.**

Firefox stops the script of a page that is going away, wherever it stands. Stopped with the store's write begun, the save made as the page hides was lost, and the one made by the next event found nothing new to write: the conversation came back with the question and no reply. The slower the store's `save`, the likelier.
