---
'@aparte/core': patch
---

Five cases where a conversation was not saved, or not entirely, are fixed. Nothing to change in your code.

- **Past some 4,800 messages**, no reply was saved any more.
- **In Firefox, a reply being written could be lost on a reload.**
- **The first question is saved before its title is made.** A page closed while a title provider was working lost it. A name the person gives meanwhile is kept.
- **`manager.init()` called again** to refresh the list no longer drops a reply that ends in the meantime.
- **A deletion your store refuses**: the conversation is back in the list, and what is written in it next is saved. `delete()` still rejects.
