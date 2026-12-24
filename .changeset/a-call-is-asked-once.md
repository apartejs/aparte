---
'@aparte/core': patch
'@aparte/plugin-subagents': patch
---

**A sub-agent's approval, left by a reload, no longer offers to run the whole sub-agent again.**

The question was asked about the call that opened it, and a yes ran everything a second time. That call reads *Stopped*, as the page on sub-agents says, whether it needed a yes itself or not.

- Under a server's loop, a yes to a sub-agent given in two tabs reaches the server once.
- Two calls to approve in one reply: when the page goes after the first, the second is asked on return. It read as a call that may have run.
- Stop, or leaving the chat, no longer waits for a browser tool that does not listen to its `signal`: its row says that it may have run, and the next message goes.
