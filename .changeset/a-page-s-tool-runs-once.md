---
'@aparte/core': patch
'@aparte/engine': patch
---

**A browser tool called by a loop on your server no longer runs again each time the page is opened.**

With `createAgentStreamRunner` or `@aparte/runner-ag-ui`, a pause may hold a tool of the page and a call that waits for a person. The tool ran at once, what it gave was kept in memory alone, and a page closed on the question and opened again ran it a second time: a mail went out at each visit. Its result is now saved on the call (`deferred.outcome` on the tool segment), and the server is handed it.

- Stopped on that question, the model read that the tool "was stopped before it ran". It reads what the tool gave.
- A page closed while the tool was at work does not run it again: the model reads that it may have run. A tool that was asking the person something asks it again.
- A call the person allowed, and whose answer from the server was lost, is said to have maybe run.
- `runStreamAgent` with `answers` sends `tool-running` for a call that waited behind the one it asked about.
