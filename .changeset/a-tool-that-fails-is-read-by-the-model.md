---
'@aparte/engine': major
'@aparte/core': major
'@aparte/locales': minor
'@aparte/runner-ag-ui': patch
---

A tool that throws no longer ends the reply: the model reads the failure and goes on.

It reads `The tool failed:` and the error's message; on a server, and in `runStreamAgent` on its own, `The tool
failed.` alone, since an error can name a path or a key. To say more, a handler returns `isError: true` with its `content`, and the row says Failed. `onToolError(error,
call)` writes the sentence for a handler that throws, and `undefined` ends the reply on the error, as in the 1.x.

The calls the model wrote after the one that failed, in the same step, do not run, and it reads that they did not:
their rows say `Not run: an earlier call failed` (`toolNotRunAfterFailure`, in the nine languages). Tools marked
`parallel: true` stop none of the others. The same goes for a tool of the page that a server or an AG-UI agent asked
for, for the steps that resume after an approval, and for a tool the app forces. A tool that does not exist is read the same way, where it ended the reply.
