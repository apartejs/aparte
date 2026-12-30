---
'@aparte/core': patch
---

A reply loses the `data-*` attributes that a script of your page would obey (`data-bs-dismiss`, `data-turbo-method`, `data-method`…). If a Markdown extension of yours writes one of them, put it on after the reply is drawn.

In a page with Bootstrap's script, a link of a reply could take the command out of an approval that was open; with Rails' or Turbo's, turn a click into a request with the reader's cookies. It takes the ones of Bootstrap, Rails, Turbo, Stimulus, htmx, UIkit, Preline, Flowbite and Datastar, whichever sanitizer is set, and leaves the others. It concerns HTML in a reply, which only marked or a Markdown function of yours draws. A tool's `details` and an approval's preview, which your code writes, keep theirs: `config.sanitizeHtml(html, { from: 'app' })`.
