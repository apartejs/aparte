---
'@aparte/core': patch
'@aparte/plugin-compaction': patch
'@aparte/provider-openai-compat': patch
'@aparte/runner-ag-ui': patch
'@aparte/runner-n8n': patch
---

In Safari, the page no longer freezes for good as a reply ends. Nothing to change in your code.

It happened once in some thousands of replies. Safari runs script inside `reader.releaseLock()` while it holds a lock that its garbage collector asks for: a collection that fell in that instant never ended. None of these packages calls it any more. If your own code reads streams in Safari, leave that call out too: a reader goes with its stream.
