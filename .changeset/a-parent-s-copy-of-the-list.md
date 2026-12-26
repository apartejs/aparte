---
'@aparte/core': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

**A copy of the message list handed back late no longer takes the place of what came since.**

A controlled chat whose parent hands back a copy a little late (`setMessages(l.map((m) => ({ ...m })))`, a serialised store) lost what had come since, on the screen, in the app's list and on the disk. Such a copy now keeps it, during the reply and after, and what the parent put on a message (`metadata`) is kept too. A list with other words, or more, is taken as it is: an app that writes its replies itself, in its own state, sees no change.

Two things to know:

- **To go back to an earlier message while a reply is written, stop the reply first.** A list of copies that ends before its question reads as a late copy. The chat's own messages (`messages.slice(0, 2)`) are taken at their word at any time.
- **To write a finished reply again in place, leave its `isStreaming` as it is.** With `true`, or without the field, an emptied message reads as an older copy of that reply.

What no longer happens:

- A list of the conversation just left, or an empty one, was written over the one that opened. So was the empty list of `lists[id] ?? []`.
- A copy without `status` nor `isStreaming`, or a list the app built meanwhile (`[...messages]`), took out words of the reply, the question or an edited one.
- "New chat" pressed while another conversation was read brought the last one back, where the model read it.
- What the app wrote in its own list was not drawn: a call that waits for a yes, a reply that is over, the messages of a conversation it had just made. A message it added was not saved.
- What was said after a second `init()` (another account) did not go to the store it came from.
- Angular: `(messagesChange)="messages = $event"` on a plain field gave NG0100 in development.
