---
'@aparte/plugin-streaming-markdown': minor
---

`@aparte/plugin-streaming-markdown` now formats a reply on its own: you can remove `@aparte/plugin-marked`, and nothing breaks if you keep it.

A finished reply reads the same as at its last chunk. What the plugin got wrong, and marked used to correct when
the reply ended, it now reads itself:

- a mark, a bracket or a backtick that is never closed is text again at the end of its paragraph: `2**31`, `*.ts`,
  `_name`, `items[0]`;
- a list item holds paragraphs, code, tables and quotes, and a paragraph after a nested list is out of it;
- an address ends where a reader sees it end, `[a](url "title")` and `<https://…>` are links, and a picture in a link
  stays in it;
- a table's columns are aligned, and a short row has all its cells;
- `~~~` fences, `1)`, `[X]`, closing `##` and the common entities are read.

Keep marked for HTML in a reply, its extensions, reference links, or HTML made on a server. The Markdown guide lists
what the two read differently. The parser, `@paulrichez/streaming-markdown`, moves to 0.4.2.
