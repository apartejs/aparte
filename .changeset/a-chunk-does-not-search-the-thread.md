---
'@aparte/core': patch
---

A reply streams 2 to 6 times faster at the end of a long conversation. Nothing to change in your code.

- Each streamed chunk searched the whole thread for its bubble. The bubble is now kept while the reply streams, and searched again when a framework redraws it, gives it to another message or takes it away.
- On a thread of 500 messages, a reply of 2,000 chunks goes from 860 to 128 ms without a framework, and from 487 to 213 ms in React.
