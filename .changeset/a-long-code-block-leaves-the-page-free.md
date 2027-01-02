---
'@aparte/core': patch
'@aparte/plugin-artifacts': patch
---

A long code block no longer freezes the page while it is written, with a highlighter that runs on the page (Shiki).

Each pass colours the block again from its first line, every 400 ms. The next one now waits four times what the last one took. At 400 lines the page was taken four fifths of the time, and is now a third.
