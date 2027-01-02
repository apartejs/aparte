---
'@aparte/core': patch
---

`<aparte-conversation-list>` no longer draws its rows again when it is given the same ones, which each save does while a reply is written.

With 2,000 conversations that was a hitch of about a quarter of a second every five seconds. A row that changed, and a list with a `renderMeta` of yours, are drawn as before.
