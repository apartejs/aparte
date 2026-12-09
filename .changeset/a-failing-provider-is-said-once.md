---
'@aparte/core': patch
---

A Markdown or highlight provider that keeps failing the same way is now logged once, as an error, instead of a warning for every block.

A highlighter that cannot start fails on every code block: the cause scrolled away under its own copies, read as noise, while nothing was coloured. The fallback is still drawn each time; a different failure is still logged, and so is the first failure of a provider you set again.
