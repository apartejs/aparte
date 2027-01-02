---
'@aparte/core': patch
---

The console says when two clients answer the same chat, and when nobody answers it. Nothing to change if you see neither.

- **Two clients on one chat**: an `AparteClient` you start beside the one `useAparteClient()`, `createAparteClient()` or `provideAparte()` starts. Each message got two replies, and you paid for both. The warning says which one to remove.
- **Nobody**: no client is started for that chat, and no listener of yours read the message. The text left the field and nothing else happened.

Both are said once. An app that answers by itself, from `aparte-send`, is told nothing: it has to read the message's `content`, and that is what is looked at.
