---
'@aparte/core': patch
---

Opening a saved conversation no longer runs a call that was saved as waiting its turn, under a rule that allows everything.

The person is asked about it, as about any other call that was open. A tool nothing gates still goes on by itself. Two open calls under one id, which no loop of aparté writes, are no longer answered by one yes: the later one is closed, and says that it did not run.
