# @aparte/plugin-storage-idb

## 1.22.1

## 1.22.0

## 1.21.1

### Patch Changes

- 8712e16: A conversation is saved without the file the browser cannot read any more. Nothing to change in your code.

  A person attached a file, then moved, deleted or saved it again before sending. `@aparte/plugin-storage-idb` refused the whole save, then every save after it: a reload lost all that was said since.

  - The message is kept with the file's name, the console names the file, and the next save tries it again.
  - The same when the browser has no room left for a new file, and for a value IndexedDB refuses in a message (a function in its `metadata`, for one).
  - With a store that turns conversations into JSON, a retry no longer sends `[object Object]` to the model in place of a file.

## 1.21.0

### Minor Changes

- 0380452: Two tabs open on the same conversation no longer erase each other's messages. Nothing to change in your code.

  The adapter has the new `update(id, change)`: it reads a conversation, changes it and writes it in one IndexedDB transaction, its files included, and the other tab waits for it. It needs an `@aparte/core` that calls it, the version released with this one. What it writes is in the same format: an older version still opens it.

## 1.20.0

## 1.19.0

## 1.18.0

## 1.17.2

## 1.17.1

## 1.17.0

## 1.16.0

## 1.15.1

## 1.15.0

## 1.14.0

## 1.13.1

## 1.13.0

## 1.12.2

## 1.12.1

## 1.12.0

## 1.11.0

## 1.10.1

## 1.10.0

## 1.9.0

## 1.8.0

## 1.7.0

## 1.6.0

## 1.5.0

## 1.4.0

## 1.3.0

## 1.2.0

## 1.1.2

## 1.1.1

## 1.1.0

## 1.0.2

## 1.0.1

## 1.0.0

### Patch Changes

- Updated dependencies [26ddd6c]
- Updated dependencies [e97d464]
- Updated dependencies [0a6dd91]
- Updated dependencies [635f69b]
- Updated dependencies [224afde]
- Updated dependencies [2e5c5ab]
- Updated dependencies [67efebe]
- Updated dependencies [99fcc42]
- Updated dependencies [e97d464]
- Updated dependencies [048864d]
- Updated dependencies [99784ad]
  - @aparte/core@1.0.0

## 0.32.1

## 0.32.0

### Patch Changes

- fc1fc9f: New package: `createIdbStorage()` keeps conversations in the browser's IndexedDB, as the conversation manager's storage adapter.

  The list is read without a single message (`loadMeta`), a conversation's messages when it opens (`loadFull`), and an attachment's file is kept in its own store (as its bytes, which Safari's private browsing accepts where it refuses a `Blob`) and given back as a `Blob` with a fresh object URL when the conversation is loaded, so it survives a reload. A save is all or nothing, and a file is written once. Pins, archives and a typed title are kept, the latter as a typed title. Options: `name` (the database, `'aparte'`), `indexedDB` (an `IDBFactory`, e.g. `fake-indexeddb` in a test), `objectUrl`. No dependency.
