---
'@aparte/core': patch
---

A code block written in a list no longer swallows the rest of the reply. Nothing to change in your code.

- **A code block ends at its own fence, wherever it stands.** The closing fence was looked for at the very start of a line, so a block a model indents under a list item never closed, and everything after it was drawn as code. The same happened to a block in a quote, one opened by four backticks or by `~~~`, and an empty one. The code comes without the indentation of its list or its quote marks, and the text of the item after it is drawn as text.
- **What was cut as a block and is not one.** Three backticks closed on their line (` ```npm i``` `) are inline code, and a sentence that mentions them no longer opens a block. A block of four backticks or more marked `markdown` is shown as a code block, with the fences it holds; one of three is still read as the reply itself.
- **The same segments however the reply is cut.** The text after a block started with an empty line or not depending on where the stream was cut.
- **Code goes back to the model, and into what Copy gives, in a fence longer than any it holds.**

A conversation saved while a block had swallowed the end of a reply keeps it that way: the segments are stored as they were cut.
