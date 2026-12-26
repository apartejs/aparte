---
'@aparte/core': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

An app that makes its `messages` again at each render (`rows.map(…)`, a store that copies) no longer loses the question just sent, or words of the reply. Nothing to change in your code.

Such a list says nothing of what came since it was made. The reply being written stays as it is, and so does the question just sent. What your app edits, clears or takes back is still its word.
