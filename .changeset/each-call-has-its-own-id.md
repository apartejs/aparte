---
'@aparte/engine': patch
'@aparte/core': patch
---

**A conversation can go from a local model to one that refuses two calls under the same id.**

A server that sends no ids has its calls numbered anew in each reply (`aparte-call-1`), so a request carried the same id twice from the second reply on. Each call now has an id of its own in a request, the ones of a conversation saved before included. The id of a call may then end in `_2`, as it did within one reply.

A reply carried on with Continue that calls a tool sends its words and the call as one assistant message, not two in a row.
