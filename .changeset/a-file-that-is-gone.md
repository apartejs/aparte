---
'@aparte/plugin-storage-idb': patch
---

**A conversation is saved without the file, or the value, IndexedDB cannot keep.** Nothing to change.

A person attached a file, then moved, deleted or saved it again before sending. The browser could not read it any more, and `@aparte/plugin-storage-idb` refused the whole save, then every save after it: a reload brought the conversation back as it stood before that file, with only a line in the console.

- The message is kept with the file's name, the console names the file, and the next save tries it again.
- The same when the browser has no room left for a new file. The largest is left out first. With no room for the words either, the save is refused, as before.
- The same for a value IndexedDB refuses in a message, a function in its `metadata` for one: that value is left out.
