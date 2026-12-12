---
'@aparte/core': patch
---

A storage adapter keeps an attachment's file from `attachment.blob` in `save`, and gives it back with a new URL in `loadFull`; core never calls `loadAttachments`. Nothing changes in the API: the contract now says so where an adapter is written.

- `save` receives each attachment with its file on `blob` and a `blob:` URL that dies with the page. Read `blob` before anything serialises the conversation (`JSON.stringify`, a message to another process), which drops it.
- `loadFull` (or `loadAll`, for an adapter without it) gives each attachment its `blob` back and a URL the page can show: `URL.createObjectURL(blob)`, `data:` or `https:`.
- `loadAttachments` stays, for an adapter that reads its stored files on its own (`@aparte/plugin-storage-idb` does); core does not call it, which its doc comment had not said.
- A test now pins that `save` is handed the file itself.
