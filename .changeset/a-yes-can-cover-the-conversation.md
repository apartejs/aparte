---
'@aparte/plugin-approval': minor
'@aparte/core': minor
---

**`setupApproval({ remember: true })` adds a third answer to an approval: « Allow in this conversation ».**

It covers the exact same command for a tool in `exec`, and every use of the tool for one in `write`; the button says which. A function in place of `true` decides for itself (`git *`), and `null` offers nothing. Without `remember`, nothing changes.

The yes is kept in memory, for the conversation it was given in: a reload asks again, another conversation asks, and in *Plan* it counts for nothing. `approval.grants` lists what was allowed and `approval.forget()` takes it back. A chat that keeps no conversations offers no third answer.

With three answers, *Reject* is the third: the digit that presses it goes from 2 to 3, and Escape still refuses.

For a policy of your own, `AparteApprovalRuling` takes `scopes` (the wider yeses to offer) and `granted` (which one was taken). A session shows them on what waits, and `session.answer(id, { action: 'accept', scope })` takes one. The tool never sees it. A yes that also changes the call's input covers that call alone.
