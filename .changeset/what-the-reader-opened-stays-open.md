---
'@aparte/core': patch
---

What a person opened in a reply stays open while the reply goes on. Nothing to change in your code.

- **A save no longer redraws the reply, in React, Vue, Svelte and Angular.** A reply being written is saved every five seconds and once more as it ends, and each save drew its rows again: a reasoning block, a tool row or a turn's fold somebody had opened closed, and what they had scrolled inside went back to its top. The save now only writes. Vanilla was not affected.
- **The answer's first words leave open a reasoning block the reader opened.** One your app opened with `collapsed: false` on the segment folds there, as before, and `updateSegment(id, { collapsed: true })` still closes any block.
- **A turn's fold does not shut over a step the reader has open.** With `setTurnSummary({ openWhileRunning: true })` it closed as soon as a text followed, since only a click on its own line counted; with `setTurnSummary(true)` it formed closed around a block being read. A step opened by your own defaults does not count, so those folds close as they did.
- **A step that joins a fold keeps its place.** A block being read went back to its first line as the next step folded it, and the keyboard focus was lost.
- **In Safari's engine, reasoning keeps its place when a tool call follows it.** With or without a fold, a block scrolled up to be read went back to its first line.
