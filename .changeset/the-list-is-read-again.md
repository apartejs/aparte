---
'@aparte/core': patch
---

**`manager.init()` called again during a reply, and a deletion the store refuses, no longer lose what is being written.**

- A reply that ended while the list was read again was not saved until the next change, and a conversation its first question was creating left the list, with nothing saved in it any more. What the store had refused was forgotten too.
- `manager.delete(id)` takes the conversation out of `manager.conversations` once the store has answered, and no longer before. Refused, the promise rejects as it did, the conversation has not moved, and what was written in it meanwhile is saved.
