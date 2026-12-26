---
'@aparte/core': minor
'@aparte/locales': minor
'@aparte/plugin-subagents': minor
'@aparte/plugin-approval': minor
---

**A reply goes on when the person opens another conversation. To cut it as before, create the manager with `backgroundReplies: false`.**

It is written, its tools run and it is saved, out of sight; the conversation opened again shows it, live while it is still being written. It needs a conversation manager, and a reply written by `AparteClient` or handed to `streamTokens`: a loop of your own, which writes in an element, is cut as before.

- **Keep the chat mounted.** A chat unmounted at each conversation (`key={id}`) takes its replies with it: they are cut, and what had arrived is saved.
- **A tool that writes in the chat, or asks in it, reads `context.target` when it does so.** It is the conversation of the reply, on screen or not. A `target` kept from before is the chat on screen, whatever it shows.
- `aparte-abort` with no id, and `client.abort()`, stop what is on screen. `{ conversationId }` stops a conversation out of sight, and `client.stop()` stops everything. A listener of yours that only reads `targetId` takes the second for the whole page.
- `aparte-message-aborted` and `aparte-message-start` say `switched: true` when the chat only shows another conversation: the reply itself goes on.
- A question asked out of sight waits: its row says so, and the panel opens when the person comes back.
- It keeps the approval mode it was left in: *Auto* chosen elsewhere runs nothing there without asking. A policy of yours that reads a switch says the same with `leave()`; one you register again at each switch has nothing to write.
- The list marks a reply nobody has read yet (`unread`), and a row's menu has *Stop* while a reply is written.

New locale key: `conversationUnread`.
