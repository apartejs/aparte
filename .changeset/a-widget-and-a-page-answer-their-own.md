---
'@aparte/core': patch
---

A chat widget with its own config, on a page that has a chat of its own, no longer answers the page's messages, and the page no longer answers the widget's. Nothing to change in your code.

- A client built with `{ config }` also answered every chat that carried no config. Beside the page's own client, a message was sent twice, and the widget's model read it.
- The other way round, a widget loaded from a CDN brings its own copy of `@aparte/core`, and the page's client answered its visitors too. Clients now see each other across copies. Both copies need this version for that.
- A client built with `{ config }`, alone on the page, still answers a chat that carries no config.
- If your page starts a client on the global config and another on `{ config }`, the second answers only the chats that carry that config: give it to the chat too (the wrappers' `config` prop, or `attachConfig`).
- An `aparte-abort` that names no chat stops every reply on the page. With the widget first in the page, the page's own reply went on.
- With two chats written without an `id`, a message sent in the second was answered in the first. Each now shows its own reply.
