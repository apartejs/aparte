---
'@aparte/core': patch
---

What your store refused is saved with the next write that lands, whichever conversation that one is of. Nothing to change in your code.

A server out of reach while a reply ends refuses its save. The next save of that conversation carried it, but there was none once the person had opened another conversation: the reply was in memory until the page closed, then lost. It is tried again after the first write that lands, and when the page is hidden or closes, once each time and never in a loop.

Your store is read first, one without `update` too: what another tab or another device wrote in that conversation meanwhile stays, and a conversation deleted there does not come back. The list read again (`init()`) while such a write lands no longer goes back to what the store held before it, and a rename made at the same moment as a message keeps the message.
