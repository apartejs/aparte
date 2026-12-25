---
'@aparte/core': major
'@aparte/kit': major
---

What a person says sits at the end of the column, with no "You" and no hour above it. Four variables put it back where it was: `--aparte-message-user-align: flex-start`, `--aparte-message-user-direction: row`, `--aparte-message-user-header: flex` and `--aparte-message-user-max-width: 100%`.

It takes 85 % of the column at most, with its files above it and its actions under it, and it reads the other way round in a right-to-left page. A person who has a name (`author`) keeps it, and the hour.

Tables, code and sources lose their boxes. A table is its rows, with a quiet header and no line between two columns. A block of code has one ground, with its language as you wrote it on the left. The list of sources has our chevron, a number a line, and links in the ink of the text. An alert and an error have a plain line instead of a rail: `--aparte-alert-rail-width` and `--aparte-error-rail-width` bring it back. Paragraphs, headings and lists have more room, all of it in the `--aparte-prose-*` variables.
