---
'@aparte/engine': minor
'@aparte/core': minor
---

A tool shows what it writes while it runs: `context.run.output(text)`.

It goes out as a `tool-output` event, every 50 ms at most and the last of it before the call's end. The row holds it in
`segment.result` while the call runs, the last 100,000 characters, and the result takes its place. `registerToolDisplay(name,
{ details: true })` shows it behind the row. The model reads the result, and only the end of what was written when the
call was cut while it ran, by a Stop, its time or a reload.
