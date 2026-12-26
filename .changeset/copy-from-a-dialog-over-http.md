---
'@aparte/core': patch
---

Copy works in a dialog of your app on a page served over plain `http://`. Nothing to change in your code.

There the browser has no clipboard to write in, and the text goes through a field out of sight. A dialog that keeps the focus inside itself (Radix, MUI, Ant Design) took it back from that field, and nothing was copied.
