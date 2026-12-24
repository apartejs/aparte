---
'@aparte/core': patch
'@aparte/plugin-approval': patch
---

A question asked on the page is no longer sent to a chat that has left it.

With a `config` of its own, a chat removed by React, Svelte or Angular registered its question panel on the page's configuration as it went: the next `requestUserInput()` with no `target` was shown nowhere and never settled, and the chat stayed in memory. `<aparte-approval-mode>` did the same with its mode.
