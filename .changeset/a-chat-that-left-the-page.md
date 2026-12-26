---
'@aparte/core': patch
---

A chat that leaves the page, or comes back to it, no longer blocks its composer or another chat. Nothing to change in your code.

- **Behind Vue's `<KeepAlive>`**, a reply that ended out of sight left the button on Stop, and Enter sent nothing. The composer reads what its chat is doing as it comes back, and sends the message that was waiting.
- **A chat with its own `config` that was removed** kept its place for questions: the next one was asked nowhere, and never answered.
- **A question from a chat that has left the page** is no longer asked in another chat, where a yes would run its tool.
