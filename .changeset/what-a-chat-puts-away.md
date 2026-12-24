---
'@aparte/core': patch
---

**A draft, and a message waiting for a reply, come back in the conversation they were written in.**

- With `keepDrafts` and a store that keeps drafts (`loadDraft`), passing quickly by a conversation wrote the text of another one over its draft, in the field and in the store. What is typed before the draft was read is no longer replaced by it.
- A message waiting for a reply, in a conversation left and then archived, was lost; archived while open, it went to the next chat. It is back in the field when its conversation is opened again.
- A note the app wrote just before opening another conversation, in the same breath, was not saved.
- `aparte-reset-done` is said once by a new chat; it was said twice.
