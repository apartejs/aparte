---
'@aparte/core': patch
---

A code block written in a list no longer swallows the rest of the reply, one with no language is drawn as code, and in a vanilla chat the words Continue adds are now saved. Nothing to change in your code.

- **A code block ends at its own fence, wherever it stands.** The closing fence was looked for at the very start of a line, so a block a model indents under a list item never closed, and everything after it was drawn as code. The same happened to a block in a quote, one opened by four backticks or by `~~~`, and an empty one. The code comes without the indentation of its list or its quote marks, and the text of the item after it is drawn as text.
- **A block with no language is a code block.** Three backticks alone were dropped and what they held was read as prose, so a file tree or a log lost its lines. It is now a `code` segment whose `language` is `''`, on a card with no language name. A bare fence that may be the end of a block already closed, in a reply wrapped in a `markdown` block for one, still opens nothing.
- **What was cut as a block and is not one.** Three backticks closed on their line (` ```npm i``` `) are inline code, and a sentence that mentions them no longer opens a block. A block of four backticks or more marked `markdown` is shown as a code block, with the fences it holds; one of three is still read as the reply itself.
- **The same segments however the reply is cut.** The text after a block started with an empty line or not depending on where the stream was cut.
- **Code goes back to the model, and into what Copy gives, in a fence longer than any it holds.**
- **A saved message that changes is saved again.** In vanilla the conversation manager kept the very messages the viewport writes into, so it compared a message with itself and wrote nothing: the store kept a reply cut after Continue had finished it, and lost what `updateMessage` changed in a message already saved, until the next message was sent. The manager now keeps its own copy. React, Vue, Svelte and Angular were not affected.

A conversation saved while a block had swallowed the end of a reply keeps it that way: the segments are stored as they were cut.
