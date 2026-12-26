---
'@aparte/core': patch
'@aparte/plugin-artifacts': patch
'@aparte/plugin-subagents': patch
---

Code blocks are set in `--aparte-code-font-family` down to the letters, a question no longer has a black frame, and a closed native popover stays closed. No code changes.

- A block's text was in the browser's own `monospace`, whatever the setting said: in Markdown, in a tool's input and output, and in artifacts.
- A question that arrived while someone was typing took the browser's black focus rectangle. In forced colours the frame is still drawn.
- `hidden` hides our elements too: `<aparte-chat hidden>` and nineteen others stayed on the page.
- A failed tool call wears the error mark, no longer the cross of a refused one. The archive and unarchive icons, whose arrows said the opposite, are redrawn.
- Every transition reads `--aparte-duration-*` and `--aparte-ease`.
