---
'@aparte/core': patch
---

Fix the focus ring of an answer to tick: it is whole on its four sides, and there is one.

In a question that takes several answers, and in a form, the line that has the focus showed two
strokes, above and under it: the line reaches past the edge of the question by its own padding, and
the area that scrolls cut it there, its ring first, then its corners. The area now starts where the
line does. The box or the round on the line drew a second ring inside the first; only the line has
one. No word and no box moves.
