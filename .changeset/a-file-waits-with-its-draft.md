---
'@aparte/core': patch
---

With `keepDrafts`, a file attached and not sent waits in its conversation, with the text. Nothing to change in your code.

The text stayed with its conversation and the file stayed in the field: it was sent to the model with the question asked in the next conversation, and was gone from the one it was attached in. It comes back with the text now. It is kept in memory: a reload loses it, whatever `saveDraft` keeps.

With drafts that come from a server, the field is empty as soon as another conversation is opened: it showed the draft of the one that was left until the next one came, and an Enter sent it there. What is typed before a draft comes is kept, after it; it was written over. So is what is typed for a conversation opened by its address before the list is read, or while a first message creates its conversation.
