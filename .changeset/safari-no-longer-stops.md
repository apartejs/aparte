---
"@aparte/core": patch
"@aparte/plugin-compaction": patch
"@aparte/provider-openai-compat": patch
"@aparte/runner-ag-ui": patch
"@aparte/runner-n8n": patch
---

In Safari, the page no longer freezes for good as a reply ends. Nothing to change in your code.

It happened once in some thousands of replies. Safari runs script inside `reader.releaseLock()` while it holds a lock that its garbage collector asks for: a collection that fell in that instant never ended, and neither did the page. We no longer call it. If your own provider, transport or tool reads a stream, leave `releaseLock()` out too: call `cancel()` when you stop before the end, and let the reader go.
