---
'@aparte/core': minor
'@aparte/locales': minor
'@aparte/plugin-subagents': minor
'@aparte/plugin-approval': minor
---

**A reply goes on when the person opens another conversation. To cut it as before, create the manager with `backgroundReplies: false`.**

It is written, its tools run and it is saved, out of sight; the conversation opened again shows the reply itself, live while it is still being written. It needs a conversation manager, and a reply written by `AparteClient` or handed to `streamTokens`: a loop of your own, which writes in an element, is cut as before.

- **Keep the chat mounted.** A chat unmounted at each conversation (`key={id}`) takes its replies with it: they are cut, and what had arrived is saved.
- **A tool that writes in the chat, or asks in it, reads `context.target` when it does so.** The reply it runs for may be out of sight by then: `context.target` is then that conversation, and no element of the page. A `target` kept from before is the chat on screen, whatever it shows.
- A question asked out of sight waits: its row says so, and the panel opens when the person comes back.
- It keeps the approval mode it was left in: *Auto* chosen in another conversation runs nothing there without asking, and when the person returns the switch goes back to that mode, unless it asks less than the one they chose since. A policy of yours that reads a switch says the same with `leave()`; one you register again at each switch has nothing to write.
- The list marks a reply nobody has read yet (`unread`, a dot and a bold title), and a row's menu has *Stop* while a reply is written.
- `aparte-abort` with no id, and `client.abort()`, stop what is on screen. A conversation out of sight is stopped with `{ conversationId }`, which a listener of yours that only reads `targetId` takes for the whole page, and `client.stop()` stops everything.
- `aparte-message-aborted` and `aparte-message-start` say `switched: true` when the chat only shows another conversation: the reply itself goes on.

New locale key: `conversationUnread`.
