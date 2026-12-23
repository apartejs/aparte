---
'@aparte/core': patch
---

A long conversation streams faster: a word that arrives no longer makes the browser restyle the whole page. Nothing to change in your code.

- The rule that stops the page scrolling behind an open dialog asked the browser to search the whole document each time something in it changed. On a thread of 1,000 messages that was 3 to 4 ms per streamed chunk; it is now 0.1 ms.
- The page behind an open `.aparte-dialog` still does not scroll. While one is open, `<html>` carries `data-aparte-dialog-shown`. One written into the page with `open` already on it, which is not a modal dialog, no longer holds the page.
