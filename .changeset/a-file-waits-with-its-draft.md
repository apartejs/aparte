---
'@aparte/core': patch
---

With `keepDrafts`, a file attached and not sent waits in its conversation, with the text. Nothing to change in your code.

The text stayed with its conversation and the file stayed in the field: it was sent to the model with the question asked in the next conversation, and was gone from the one it was attached in. It comes back with the text now. It is kept in memory: a reload loses it, whatever `saveDraft` keeps.
