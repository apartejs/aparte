---
'@aparte/core': patch
'@aparte/plugin-ask-user': patch
---

A chat your app moves in the page, to full screen and back for one, keeps the question it was asking.

Taking the element out ended the question at once, even when it came back in the same gesture. It ends now only when
the chat does not come back, or when `<aparte-elicitation>` is put in another chat.

A conversation built from your server's own data, with segment ids of its own, follows its tool calls: after an
answer the row said "awaiting approval" for ever. And a question of `ask_user` that ended with no answer, stopped or
its page closed, stays in the thread, alone.
