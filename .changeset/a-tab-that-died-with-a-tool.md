---
'@aparte/core': patch
---

A conversation open in a second tab asks about a tool again once the tab that was running it is closed.

It looked once, as it opened, and was told that another tab had the call. If that tab was closed after, or had been a
moment before, nothing was ever asked: the reply stood there until the page was loaded again. It now waits for the other
tab to let go, reads what came of the call, and asks only about what is still open. A reply that an agent on a server had
paused goes on there too.
