---
'@aparte/core': patch
'@aparte/kit': patch
'@aparte/plugin-cards': patch
---

In the high contrast mode of Windows, four things are seen again: the tab on show, a context gauge near its end, the marks of `<aparte-scroll-rail>`, and the ring of a picture that has the focus. Nothing to change in your code.

A gauge at `warn` or `danger` now sets `--aparte-progress-fill` instead of the `background` of its bar. A rule of yours on `aparte-context[data-level] .aparte-progress__bar` still wins.
