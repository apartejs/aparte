---
'@aparte/core': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

An app that makes its `messages` again at each render (`rows.map(…)`, a store that copies) no longer loses the question just sent, or words of the reply. Nothing to change in your code.

Such a list says nothing of what came since it was made. The reply being written, and the messages that came after the ones it holds, stay. What your app edits or takes out is still its word.
