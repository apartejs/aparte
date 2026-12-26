---
'@aparte/plugin-storage-idb': patch
'@aparte/core': patch
---

A conversation is saved without the file the browser cannot read any more. Nothing to change in your code.

A person attached a file, then moved, deleted or saved it again before sending. `@aparte/plugin-storage-idb` refused the whole save, then every save after it: a reload lost all that was said since.

- The message is kept with the file's name, the console names the file, and the next save tries it again.
- The same when the browser has no room left for a new file, and for a value IndexedDB refuses in a message (a function in its `metadata`, for one).
- With a store that turns conversations into JSON, a retry no longer sends `[object Object]` to the model in place of a file.
