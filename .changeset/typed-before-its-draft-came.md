---
'@aparte/core': patch
---

What is typed while a conversation's draft is still on its way is kept when the page closes. Nothing to change.

With `keepDrafts` and drafts on a server, a conversation opens before its draft has come. What was written in that moment stayed in memory only: a page that closed, or a conversation that was left and never opened again, lost it. It is now written to your `saveDraft`, after the draft that was there, which is read first. A store that cannot be read is not written over.
