---
'@aparte/core': minor
---

`observeElicitations` also hands you what a conversation asks once the person has left it, and `respond()` answers it from there.

A reply goes on in 2.0 when another conversation is opened, and may ask for an approval nobody sees. Each question says its `request.conversationId`. One that was on screen as the person left is settled, then handed to you again.
