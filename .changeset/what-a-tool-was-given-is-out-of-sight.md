---
'@aparte/core': major
---

A tool's raw input and output are shown when your app asks: `registerToolDisplay('*', { details: true })`.

The row of a call is a line alone by default, with nothing to open. `details: true` puts Input and Output behind it, a
function puts what it returns, `false` is the default. What a plugin puts there, a sub-agent's conversation, keeps its
place under `true`. An entry is used whole, so a tool with a display of its own says
it there. The approval panel shows what a call was given, as before.
