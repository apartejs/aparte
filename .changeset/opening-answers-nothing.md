---
'@aparte/core': patch
---

With the loop on a server, opening a saved conversation no longer runs the tool that was waiting for a yes. Nothing to change in your code.

A policy that allows everything today (the *Auto* mode of `@aparte/plugin-approval` for one) answered in the person's place as the conversation opened. They are asked now; after a first yes, the policy answers again. An `approvalResolver` of yours still decides, and a tool that nothing gates still goes on by itself.
