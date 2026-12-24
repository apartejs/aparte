---
'@aparte/core': major
---

A reply that fails keeps what its tools did, and the person can go on from there.

The model reads the calls and results of a failed reply at the next message, where nothing of it was sent. **Continue**
shows under a reply that failed after a tool, for a reason that passes: it asks for the next step, and runs no tool
again, and sends the question with its files.

A call to the model that fails before its first word, for a reason that passes (a 429, a 5xx, the network), is made
again after 1 second, then 4, before the reply fails. `maxRetries` says how many times, on `AparteClient`, a session
and `createAparteAgentHandler`: 2 by default, `0` for the 1.x.

A call cut while it ran (Stop, its time, a lost connection) tells the model that it may have changed something, where it
read "stopped before it ran" and did it again.

When a conversation no longer fits, or a provider refuses it for what it holds, the long results of the reply that
failed leave the history, so the next message goes through. A provider that does not say why costs one message more.
