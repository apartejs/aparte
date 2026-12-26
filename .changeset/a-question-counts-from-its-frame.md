---
'@aparte/core': patch
---

A click made before a question or an approval could be read is refused on a slow machine too.

The half second in which a new question takes no click was counted from when it was made. On a page
that draws slowly it was partly over before the question was on screen, so a click made at once could
still say yes to a tool nobody had read about. It is counted from the frame that draws it now.
