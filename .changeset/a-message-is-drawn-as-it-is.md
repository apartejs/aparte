---
'@aparte/core': patch
'@aparte/angular': patch
---

**A message your app updates, empties or takes apart is drawn as it now is, and a part that fails costs itself alone.**

- A message handed back without its parts, its text or its files is drawn without them, and a text that comes back `null` writes nothing.
- `updateMessage()` with parts in place of the text shows them, and `removeSegment()` gives the message's text back, with neither error mark nor waiting state.
- A stored message with a hole in its parts, or a file your own renderer no longer reads, costs that part. Under React the whole page went.
- In Angular, a card that throws on an old result leaves its tool's name in its place. It froze the chat and the rest of the app.
- A conversation opened while the chat is behind a tab is drawn when the chat is back. Its replies were blank.
- Beside a card your framework draws, the waiting dots and *Continue* follow a call that was answered.
- A message being edited is not drawn beside its editor when the chat is moved in the page.
