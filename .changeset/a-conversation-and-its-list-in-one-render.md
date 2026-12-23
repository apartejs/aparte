---
'@aparte/core': patch
'@aparte/react': patch
'@aparte/vue': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

An app that changes the conversation and the list of messages in the same render no longer mixes two conversations. Nothing to change in your code.

- The chat took the list first, then saved what it showed into the conversation it was leaving. A reply being written was lost, and the messages and the title of the other conversation were saved in its place. A new chat opened with an empty list saved that empty list.
- With the id of a conversation just created, an empty list wiped its first message from the screen.
- When both props change together, the conversation is now followed first, and the chat shows what that conversation holds. The list given in that same render is not applied; one you give later is, as before.
