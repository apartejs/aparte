---
'@aparte/core': patch
---

Editing a message, or asking for another reply, while no model is chosen no longer loses replies. Nothing to change in your code.

- An edit changed the message and deleted every reply to it before finding out that nothing could answer. It now changes nothing.
- A retry left an empty reply waiting for ever. It now ends on the error, and the reply it was asked to replace is one click away.
- Both fire `aparte-message-error` with `CONFIG_NO_PROVIDER`, or `CONFIG_MISSING_KEY` when the chosen provider is not registered, as a send already did. The console warning now reads `Turn refused: no model is selected`, where it said `Send dropped`.
