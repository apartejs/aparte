---
'@aparte/plugin-storage-idb': patch
---

The pictures of a conversation leave the browser's memory when it is deleted. Nothing to change.

Each file read from IndexedDB is shown through a `blob:` URL, which holds the file until the page closes. Deleting the conversation now revokes the ones it had, unless a copy of that conversation still shows them. If you pass your own `objectUrl`, its URLs are yours to revoke, as before.
