---
'@aparte/plugin-storage-idb': minor
---

Two tabs open on the same conversation no longer erase each other's messages. Nothing to change in your code.

The adapter has the new `update(id, change)`: it reads a conversation, changes it and writes it in one IndexedDB transaction, its files included, and the other tab waits for it. It needs an `@aparte/core` that calls it, the version released with this one. What it writes is in the same format: an older version still opens it.
