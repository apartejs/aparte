---
'@aparte/core': patch
---

**A retry no longer sends `[object Object]` in place of a file.** Nothing to change.

A store that turns a conversation into JSON, such as the `localStorage` one of the guide, brings an attached file back as an empty object. A retry, an edit, a Continue or an approval answered after a reload sent that object to the model as the file: the words `[object Object]` for a text, and the same fifteen letters as the bytes of a picture, which a provider refuses. The file is left out now, and the console names it. To have it back after a reload, keep its `blob`, as [`@aparte/plugin-storage-idb`](https://apartejs.dev/guides/conversation-persistence/#keep-them-in-the-browser) does.
