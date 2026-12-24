---
'@aparte/core': patch
---

**Calling `manager.init()` again during a reply no longer loses that reply, and a deletion the store refuses is undone.**

- A reply that ended while the list was read again was not saved until the next change, and a conversation its first question was creating left the list, with nothing saved in it any more.
- After a `manager.delete(id)` the store rejected, the chat still showed the conversation while nothing written there was saved. It is now back in the list where it was, and the promise still rejects.
