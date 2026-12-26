---
'@aparte/core': patch
---

**Two approvals asked at once both survive a reload.** Nothing to change.

Two calls of one reply to a tool that is `parallel: true` and needs an approval; the first was allowed and at work, the second was being asked, and the page was reloaded. The two were asked again, one after the other, but the yes to the second did nothing: its tool did not run and the reply stopped there. Reloaded once more, the page did not ask about it at all, and the model read that a call nobody had allowed may have run.
