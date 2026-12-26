---
'@aparte/core': patch
---

**What the store refused is saved with the next write that lands, whichever conversation that one is of.** Nothing to change.

A server out of reach while a reply ends refuses its save. The next save of that conversation carried it, but there was none once the person had opened another conversation, or when the reply had ended out of sight: the reply was in memory until the page closed, then lost. It is tried again after the first write that lands, and when the page is hidden or closes. A conversation the store keeps refusing is tried once for each write that lands, never in a loop.
