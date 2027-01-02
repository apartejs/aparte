---
'@aparte/core': minor
'@aparte/plugin-approval': patch
---

With the loop on a server, opening a saved conversation no longer runs the tool that was waiting for a yes. If your own approval policy allows a call nothing should ever stop, a read or a question to the person, answer `{ verdict: 'allow', ungated: true }`.

A policy that allows everything today (the *Auto* mode of `@aparte/plugin-approval` for one) answered in the person's place as the conversation opened. They are asked now, about each call that waited. Once they have said yes to one, the policy answers for the calls the model makes next; after a no, the next try is asked about too. An `approvalResolver` of yours still decides.

A tool of the page that is `ungated` goes on by itself, and so does one with no `needsApproval` that no policy speaks of; a call the server itself paused for an approval is always asked about. A policy that refuses still refuses. `@aparte/plugin-approval` says it of the reads you list, and of the tools you do not list that ask for no approval: a question of `ask_user` comes back as it was.
