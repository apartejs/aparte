---
'@aparte/core': minor
'@aparte/react': minor
'@aparte/vue': minor
'@aparte/svelte': minor
'@aparte/angular': minor
---

Lay out the messages in a word: `message-layout="bubbles"` puts a bubble on each side, `"log"` puts who and when in a margin and the words of both in one column.

`messageLayout` in React, Vue, Svelte and Angular. Without it, or with `reply`, nothing moves. It can change while the chat is open, and takes no colour of its own: your theme or your skin gives them. In a chat narrower than about 640px a log writes who and when over the words.

The message box has two more layouts: `composer-layout="under"` puts your toolbar under the box, `"dock"` runs the box from one side of the chat to the other with no frame.

`AparteMessageLayout` is exported beside `AparteComposerLayout`.
