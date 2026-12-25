---
"@aparte/core": patch
---

With a kit of components, a dialog or a menu that takes more than a second to leave the screen gives the focus back where it was. Nothing to change in your code.

Core waits for a component to say `onClosed`, and one second at most for a kit that never says it. A theme with a long exit, or a page that draws slowly, went past that second: the focus left with the dialog, and the next key went to the page. Core now waits as long as the dialog or the menu is still on the screen, six seconds at most.
