---
'@aparte/core': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

**A copy of the message list handed back late no longer takes the place of what came since.**

A controlled chat whose parent hands back a copy (`setMessages(l.map((m) => ({ ...m })))`, a serialised store) a little late had its reply replaced by that older copy, and what had come since was gone from the screen, from the app's list and from the disk. A copy made while the reply was being written, and behind it, now keeps what came since: during the reply, after its end, after a server's pause, and when a database gave its keys back in another order. What the parent put on the message (`metadata`) is kept too. A list that has other words, or more, is taken as it is: an app that writes its replies itself, in its own state, sees no change.

- A list of the conversation just left, or an empty one, handed back while the next one opens is not written over it. A parent that holds the list is told once what the conversation it opened holds.
- A copy that lacks what was asked since (an app that shows what its server answers of each list it saved) takes neither the question nor its reply out. While a reply is written, a list of copies that stops before its question reads as such a copy: stop the reply first to go back to an earlier message. The chat's own messages (`messages.slice(0, 2)`) are taken at their word at any time.
- Rows that keep the words alone, with neither `status` nor `isStreaming`, lose no word of a reply being written.
- What the chat adds is reported once its reply begins. A list the app builds meanwhile (`[...messages]`, `rows.map(…)`) no longer takes out the question, the edited one, or what an advisor wrote.
- With one list per conversation (`lists[id] ?? []`), the empty list of a conversation the app was not given no longer empties it.
- New chat pressed while another conversation is read, or one that cannot be read: the app hears that the chat is empty. It used to bring the last conversation back in the new chat, where the model read it.
- What the app writes in its own list is drawn: a call that waits for a yes or has ended, a reply that is over. And a conversation it has just made is filled from its list, whatever ids its messages have.
- A message the app added to its list stays when the open conversation is chosen again, and is saved.
- `init()` called again with a conversation on the screen (another account, a list read again): what is said in it is kept in the store it came from.
- Angular: `(messagesChange)="messages = $event"` on a plain field no longer gives NG0100 in development when the conversation that opens is already in memory.
- To write a finished reply again in place, leave its `isStreaming` as it is. With `true`, or without the field, an emptied message reads as an older copy of that reply.
