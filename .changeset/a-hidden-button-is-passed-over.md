---
'@aparte/core': patch
---

The arrows skip a button or a tab your stylesheet hides.

In a row of actions, and among tabs, a part with `display: none` was still one of the stops of the arrows: the focus went nowhere, and a tab nobody sees could be chosen. This is for the browser's elements and aparté's look; your own components keep their own keyboard.
