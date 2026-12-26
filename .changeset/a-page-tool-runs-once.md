---
'@aparte/core': patch
---

With the loop on your server, a tool of the page that has run does not run again when the conversation is opened again. Nothing to change in your code.

- While another call of the same step waited for the person, what the tool gave was kept nowhere: each opening ran it once more, so an e-mail could leave twice. It is now saved with the conversation as soon as the tool ends.
- After a Stop, or a new message in place of the answer, the model reads what the tool gave. It read "stopped before it ran", and could run it again.
- **Stop frees the chat at once**, even when the tool ignores its signal. The model then reads that it may have run.
