---
'@aparte/kit': patch
---

The list of an `<aparte-select>`, the one of models or of approval modes, is whole on the screen, and opens at its button wherever the chat is. Nothing to change in your code.

It always started at the left of its button. Wider than a short name since it has a least width, it was cut on the right of a phone, by up to 96px, and by half in a page read from right to left. It now lines up with the end of its button there, and keeps 8px from the edges.

In a panel of yours with a `transform` or a `filter`, a drawer that slides or a card that floats, it opened far from its button. It is in the browser's top layer now, where nothing around it moves it or cuts it. `--aparte-select-z` is for a browser without `popover`.
