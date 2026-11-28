---
"@aparte/core": patch
---

Retry and Edit now send the message's files again, as the send did: a picture sent with no text no longer goes out empty, and a picture sent with text no longer goes out as the text alone.

The send inlined the person's files as parts; a retry and an edit rebuilt the message from its text alone. A picture sent with no text was then neither in the history nor in `userMessage`, so the retry of a reply that failed before its first word asked nothing at all, and a runner whose agent keeps its own memory (n8n, a Laravel agent) had nothing to make up for it with. The client now reads the files back from the message's attachments — the `File` a send keeps on `blob`, else a `blob:` or `data:` url, which is what a storage adapter rebuilds on reload — inlines them by the same `rawFileInject` and `fileInjectFilter`, and hands them to the runner as `files`, as a send does. An `https:` url is not fetched: that file does not go, and the console says so once per name. (apartejs/aparte#297)

Two more changes come with it. On the turns after a picture sent alone, the history no longer drops that message: it stands as the names of its files (`[Attached: cat.png]`), so the answer after it still follows a question. And a message that is only files goes as its parts, without an empty text part beside them, which some APIs refuse.
