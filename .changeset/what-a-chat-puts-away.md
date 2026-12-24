---
'@aparte/core': patch
---

**A draft, and a message waiting for a reply, always come back in the conversation they were written in.**

- With `keepDrafts` and a store that keeps drafts (`loadDraft`), passing quickly by a conversation wrote the text of another one over its draft, in the field and in the store.
- A message waiting for a reply, in a conversation left and then archived, was lost. It is back in the field when the conversation is opened again.
- `aparte-reset-done` is said once by a new chat; it was said twice.
