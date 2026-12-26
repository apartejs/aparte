---
"@aparte/core": major
---

A reply keeps the classes and the `data-*` attributes that Markdown and highlighters write, and no other. If a Markdown extension of yours writes its own, name them: `aparteGlobalConfig.setReplyMarkup({ classes: ['callout', 'callout-*'], data: ['data-mention'] })`.

With a kit of components, the chat wears your library's classes: a reply that wrote them could draw an *Allow* nobody can tell from the real one, or cover the page. And a library's script listens for some `data-*` on the whole page: with Bootstrap's, a link in a reply took the command out of an open approval.

It concerns HTML in a reply, which only marked or a Markdown function of yours draws. What your own code writes keeps everything: a highlighter's block, a tool's `details`, the preview of an approval. `config.sanitizeHtml(html, { from: 'app' })` does the same for yours.
