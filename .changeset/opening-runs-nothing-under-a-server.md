---
"@aparte/core": patch
---

Under a loop on a server, opening a saved conversation no longer runs the tool that was waiting for a yes. Nothing to change in your code.

A rule that allows everything today (the *Auto* mode of `@aparte/plugin-approval` for one) answered in the person's place as the conversation opened. They are asked, as they are when the loop runs in the page; after a first yes, the rule answers again. With nobody to ask, the call stays as it was left. An `approvalResolver` of yours still decides, and a tool that needs no approval, in an app with no approval policy, still goes on by itself.
