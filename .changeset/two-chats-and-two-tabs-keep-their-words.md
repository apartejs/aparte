---
'@aparte/core': minor
---

Two chats, or two tabs, open on the same conversation no longer erase each other's messages. Nothing to change if you save with `@aparte/plugin-storage-idb`; an adapter of your own needs one more method for two tabs.

- **Two chats on one page.** A save wrote the whole conversation as its chat showed it, over what the other had written. It now writes what its own chat changed, on the conversation as it stands: both exchanges are kept, one after the other.
- **Two tabs.** A new optional method of the storage adapter, `update(id, change)`, reads, changes and writes in one step. With it, both exchanges are kept, a rename or a pin made in the other tab stays, and a conversation deleted in the other tab stays deleted. Without it, `save` is called as before, and the last tab to save wins. The [persistence guide](https://apartejs.dev/guides/conversation-persistence/#two-tabs-on-one-conversation) has an example for `localStorage` and one for a server.
- **"New chat" during a reply** saves that reply as cut (`interrupted: 'page'`), as opening another conversation already did.
- **A slow title provider no longer holds the save** of a message that was edited: the messages are written first, the title after.
- If your adapter already has a method named `update` that does something else, rename it.
