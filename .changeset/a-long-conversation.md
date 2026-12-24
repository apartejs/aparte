---
'@aparte/core': patch
---

**A conversation of more than about 4,500 messages is saved again, and a long one costs its length.**

- Every save failed past that size, with nothing on the screen to say so: the reply came back empty after a reload. There is no such size any more.
- A list given to a session kept in a conversation (`linkConversation`, then `setMessages` or `append` in a loop) is saved once and not once a message: 1,000 messages held the page for 5 seconds.
- `appendMessage` in a loop is saved once and laid out twice, not once a message.
- During a reply at the end of a long thread, core no longer goes through every bubble at each frame: it was 15% of the work with 1,000 messages. A parent's list read again takes a time in proportion to it.
