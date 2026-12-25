---
'@aparte/core': patch
'@aparte/plugin-artifacts': patch
'@aparte/plugin-subagents': patch
---

Code blocks are set in `--aparte-code-font-family` down to the letters, a question no longer has a black frame, and a closed native popover stays closed. No code changes.

- Code: the browser gives `<code>` a `monospace` of its own, so a block's text was in Courier New or Consolas while the setting reached only the box around it. In Markdown fences, tool input and output, and artifacts too.
- A question that arrives while someone is typing took the browser's focus rectangle, square and black, inside the composer. In forced colours the frame is still drawn.
- `hidden` hides our elements too: `<aparte-chat hidden>`, `<aparte-composer hidden>` and eighteen others stayed on the page.
- `<div class="aparte-popover" popover>` showed before it was opened.
- A failed tool call wears the error mark; the cross it shared with a refused call is the refusal's.
- The archive and unarchive icons are redrawn: their arrows said the opposite.
- The transitions that spelled their own duration or curve read `--aparte-duration-*` and `--aparte-ease`.
