---
"@aparte/core": patch
---

Closing the file picker without choosing a file leaves nothing on the page. Nothing to change in your code.

Its hidden `<input type="file">` stayed in the document, one more each time the picker was closed.
