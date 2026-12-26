---
'@aparte/core': patch
---

With the loop on your server, a tool of the page that ran already is no longer answered as refused. Nothing to change in your code.

- The conversation is opened again, an earlier call of the same step is refused: the tool that had run was sent to your server as "not run", and the model could ask for it again. The server now gets what the tool gave.
- A message sent while the list of conversations is still loading starts a conversation of its own. What is typed after it no longer follows into the one the page was opened on.
