---
'@aparte/core': patch
'@aparte/engine': patch
---

**A browser tool called by a loop on your server no longer runs again each time the page is opened.**

With `createAgentStreamRunner` or `@aparte/runner-ag-ui`, a pause may hold a tool of the page and a call that waits for a person. A page closed on that question and opened again ran the tool a second time: a mail went out at each visit. Its result is now saved on the call (`deferred.outcome` on the tool segment), and the server is handed it.

- A page closed while the tool was at work does not run it again: the model reads that it may have run. So it does for a call the person allowed whose answer from the server was lost.
- Stopped on the question, the model reads what the tool gave, and no longer that it "was stopped before it ran".
- `runStreamAgent` with `answers` sends `tool-running` for a call that waited behind the one it asked about.
