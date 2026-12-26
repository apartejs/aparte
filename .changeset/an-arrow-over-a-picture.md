---
"@aparte/core": patch
"@aparte/plugin-cards": patch
---

The pictures of a media card open in the middle of the page, close when they are closed, and have arrows you can see, with any kit. Nothing to change in your code.

- Tailwind's reset takes the margin that centres a browser's dialog: with a kit of components, the pictures opened in the top left corner.
- A kit's class that sets `display` on a dialog showed the closed one too: with Bootstrap, the pictures stayed on screen after Escape.
- The arrows wore the kit's soft button as it is. Bootstrap's has no ground of its own: a dark line on a dark picture. They have the surface of the card under them now, as they had with no kit.
