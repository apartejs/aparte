---
'@aparte/core': patch
---

A browser tool a server loop paused on runs once, even in a page that opens the conversation without its server. Nothing to change in your code.

The page ran the tool, then went on with its own loop, which took the call for one still to run: the tool ran a second time, and one with `needsApproval` was asked about twice. The model now reads what the first run gave.
